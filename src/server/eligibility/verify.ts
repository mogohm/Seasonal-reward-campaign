import 'server-only';
import { pool, withTx } from '../db/pool';
import { newId, timingSafeEqualStr } from '../crypto';
import { env } from '../env';
import { fail } from '../errors';
import { hit } from '../ratelimit';
import { acceptsDraws, publicState, requirePublicCampaign } from '../campaigns';
import { createSession, findSession, revokeSession } from '../auth/customer-session';
import { sessionAcceptedVersion } from './terms';
import { cleanBrandId, normalizeMobile } from '@/lib/phone';
import { parseConfig } from '../settings/config';

export interface VerifyOk { token: string; remaining: number; hasHistory: boolean }

/**
 * Low-assurance verification (Brand ID + registered mobile on the SAME customer record). Not OTP — see D09.
 * Every failure reason collapses to one generic INVALID_VERIFICATION so the response cannot be used to
 * enumerate IDs, phones or eligibility.
 */
export async function verifyCustomer(slug: string, token: string | null, brandIdRaw: unknown, mobileRaw: unknown, ip: string): Promise<VerifyOk> {
  const db = pool();
  const c = await requirePublicCampaign(db, slug);
  const state = publicState(c);
  if (state === 'MAINTENANCE') throw fail(503, 'MAINTENANCE');
  if (state === 'COMING_SOON') throw fail(409, 'COMING_SOON');

  // Terms acceptance for the CURRENT version must already be bound to this session (T01/T02).
  const session = await findSession(db, token, c.id);
  if (!session || !c.current_terms_version || !(await sessionAcceptedVersion(db, session.id, c.current_terms_version))) {
    throw fail(403, 'TERMS_REQUIRED');
  }

  const rl = env.verifyRate;
  const verifyBy = parseConfig(c.config).verifyBy ?? 'BRAND_ID';
  // PHONE: the registered mobile is the only factor (approved for that campaign only, see docs/22). Anything sent as an ID is ignored.
  const byPhone = verifyBy === 'PHONE';
  // Optional: the member also types a nickname. It never decides eligibility; it is stored with the member after the phone matched.
  const collectNickname = byPhone && parseConfig(c.config).collectNickname === true;
  const brandId = cleanBrandId(brandIdRaw);
  const mobile = normalizeMobile(mobileRaw);
  const checks = await Promise.all([
    hit('verify-ip', `${c.id}:${ip}`, rl.ipMax, rl.windowSec),
    hit('verify-session', session.id, rl.sessionMax, rl.windowSec),
    hit('verify-id', `${c.id}:${(byPhone ? mobile : brandId) ?? 'invalid'}`, rl.identifierMax, rl.windowSec),
  ]);
  if (checks.some((r) => !r.allowed)) throw fail(429, 'RATE_LIMITED');

  // Always run the lookup, even for malformed input, to keep timing uniform.
  // The second factor is the Brand ID by default, or the member nickname (exact, case-sensitive) when the campaign says so.
  // Either way the value arrives in the same request field and must sit on the SAME customer record as the phone.
  const byNickname = verifyBy === 'NICKNAME';
  const r = await db.query<{ id: string; normalized_mobile: string; total_chances: number; used_chances: number; status: string; draws: number }>(
    `SELECT cu.id, cu.normalized_mobile, e.total_chances, e.used_chances, e.status,
            (SELECT count(*) FROM draws d WHERE d.campaign_id = e.campaign_id AND d.customer_id = cu.id)::int AS draws
     FROM customers cu JOIN eligibilities e ON e.customer_id = cu.id AND e.campaign_id = $1
     WHERE ${byPhone ? 'cu.normalized_mobile = $2' : byNickname ? 'cu.nickname = $2' : 'cu.brand_id = $2'} ORDER BY cu.id LIMIT 50`, [c.id, (byPhone ? mobile : brandId) ?? '']);
  // A nickname is not unique by itself: every record carrying it is compared, without stopping early.
  let row: (typeof r.rows)[number] | undefined;
  let phoneOk = false;
  for (const cand of r.rows.length ? r.rows : [undefined]) {
    const ok = timingSafeEqualStr(cand?.normalized_mobile ?? 'x', mobile ?? 'y');
    if (ok && !phoneOk) { row = cand; phoneOk = true; } else if (!row) row = cand;
  }
  if (!row || ((!byPhone || collectNickname) && !brandId) || !mobile || !phoneOk || row.status !== 'ELIGIBLE') throw fail(422, 'INVALID_VERIFICATION');

  const hasHistory = row.draws > 0;
  // Outside the active window only owners with committed history may sign in, purely for result recovery (T20).
  if (!acceptsDraws(c) && !hasHistory) throw fail(422, 'INVALID_VERIFICATION');

  // Rotate: the pre-verification session is revoked, and the terms acceptance is bound to the customer + new session.
  const created = await withTx(async (tx) => {
    await revokeSession(tx, session.id);
    const s = await createSession(tx, c.id, row.id);
    // The typed nickname is kept as long as this member has not drawn yet; after the draw the stored one stays (it is on the result and in the sheet).
    if (collectNickname && !hasHistory) await tx.query(`UPDATE customers SET nickname = $2 WHERE id = $1 AND nickname IS DISTINCT FROM $2`, [row.id, brandId]);
    await tx.query(
      `INSERT INTO terms_acceptances(id, campaign_id, session_id, customer_id, terms_version, accepted_at)
       SELECT $1, campaign_id, $2, $3, terms_version, accepted_at FROM terms_acceptances
       WHERE session_id = $4 AND terms_version = $5 ORDER BY accepted_at LIMIT 1`,
      [newId(), s.id, row.id, session.id, c.current_terms_version]);
    return s;
  });
  return { token: created.token, remaining: Math.max(0, row.total_chances - row.used_chances), hasHistory };
}
