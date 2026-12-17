import { afterAll, describe, expect, it } from 'vitest';
import { closePool, pool } from '@/server/db/pool';
import { acceptTerms } from '@/server/eligibility/terms';
import { verifyCustomer } from '@/server/eligibility/verify';
import { findSession } from '@/server/auth/customer-session';
import { meState, ownResult, ownResults, performDraw } from '@/server/rewards/draw';
import { drawOnce, errCode, idemKey, makeCampaign, makeCustomer, signIn } from '../helpers/db';

afterAll(closePool);

describe('terms gate', () => {
  it('T01 direct verify before acceptance is rejected server-side', async () => {
    const c = await makeCampaign();
    const cust = await makeCustomer(c);
    expect(await errCode(verifyCustomer(c.slug, null, cust.brandId, cust.mobile, 'ip-t01'))).toBe('TERMS_REQUIRED');
    expect(await errCode(verifyCustomer(c.slug, 'forged-token', cust.brandId, cust.mobile, 'ip-t01'))).toBe('TERMS_REQUIRED');
  });

  it('T02 accepting an old version after the version changed requires the new version', async () => {
    const c = await makeCampaign();
    const cust = await makeCustomer(c, 2);
    const pre = await acceptTerms(c.slug, null, 'V1');
    await pool().query(`INSERT INTO terms_versions(campaign_id, version, terms_text, privacy_text) VALUES ($1,'V2','t2','p2')`, [c.id]);
    await pool().query(`UPDATE campaigns SET current_terms_version = 'V2' WHERE id = $1`, [c.id]);
    // old acceptance no longer sufficient, and V1 can no longer be accepted
    expect(await errCode(verifyCustomer(c.slug, pre.newToken, cust.brandId, cust.mobile, 'ip-t02'))).toBe('TERMS_REQUIRED');
    expect(await errCode(acceptTerms(c.slug, pre.newToken, 'V1'))).toBe('TERMS_VERSION_MISMATCH');
    await acceptTerms(c.slug, pre.newToken, 'V2');
    const ok = await verifyCustomer(c.slug, pre.newToken, cust.brandId, cust.mobile, 'ip-t02');
    expect(ok.remaining).toBe(2);
  });

  it('T02b a verified customer cannot draw after the version changes until re-accepting', async () => {
    const c = await makeCampaign();
    const cust = await makeCustomer(c, 1);
    await signIn(c, cust);
    const me = await meState(c.id, cust.id);
    await pool().query(`INSERT INTO terms_versions(campaign_id, version, terms_text, privacy_text) VALUES ($1,'V2','t2','p2')`, [c.id]);
    await pool().query(`UPDATE campaigns SET current_terms_version = 'V2' WHERE id = $1`, [c.id]);
    expect(await errCode(performDraw({ campaignId: c.id, customerId: cust.id, intentId: me.intentId!, idempotencyKey: idemKey(), giftNo: 1 }))).toBe('TERMS_REQUIRED');
    expect((await meState(c.id, cust.id)).status).toBe('TERMS_REQUIRED');
    const used = await pool().query(`SELECT used_chances FROM eligibilities WHERE campaign_id = $1 AND customer_id = $2`, [c.id, cust.id]);
    expect(used.rows[0].used_chances).toBe(0);
  });

  it('acceptance time is the database clock and is bound to the customer on verify (session rotated)', async () => {
    const c = await makeCampaign();
    const cust = await makeCustomer(c);
    const pre = await acceptTerms(c.slug, null, 'V1');
    const v = await verifyCustomer(c.slug, pre.newToken, cust.brandId, cust.mobile, 'ip-bind');
    expect(v.token).not.toBe(pre.newToken);
    expect(await findSession(pool(), pre.newToken, c.id)).toBeNull(); // old session revoked
    const s = await findSession(pool(), v.token, c.id);
    expect(s?.customerId).toBe(cust.id);
    const acc = await pool().query(`SELECT customer_id, accepted_at FROM terms_acceptances WHERE session_id = $1`, [s!.id]);
    expect(acc.rows[0].customer_id).toBe(cust.id);
    expect(Math.abs(Date.now() - new Date(acc.rows[0].accepted_at).getTime())).toBeLessThan(60_000);
  });
});

describe('verification', () => {
  it('T03 ID with a different customer’s phone gets the same generic rejection as an unknown ID', async () => {
    const c = await makeCampaign();
    const a = await makeCustomer(c);
    const b = await makeCustomer(c);
    const tok = (await acceptTerms(c.slug, null, 'V1')).newToken;
    const wrongPair = await verifyCustomer(c.slug, tok, a.brandId, b.mobile, 'ip-1').catch((e) => e);
    const unknown = await verifyCustomer(c.slug, tok, 'NOPE-UNKNOWN', a.mobile, 'ip-2').catch((e) => e);
    const badPhone = await verifyCustomer(c.slug, tok, a.brandId, 'not-a-phone', 'ip-3').catch((e) => e);
    for (const e of [wrongPair, unknown, badPhone]) { expect(e.code).toBe('INVALID_VERIFICATION'); expect(e.status).toBe(422); }
    expect(wrongPair.message).toBe(unknown.message);
    expect(wrongPair.message).toBe(badPhone.message);
  });

  it('T03b blocked or not-in-campaign customers are rejected generically', async () => {
    const c = await makeCampaign();
    const other = await makeCampaign();
    const blocked = await makeCustomer(c, 1, { status: 'BLOCKED' });
    const elsewhere = await makeCustomer(other);
    const tok = (await acceptTerms(c.slug, null, 'V1')).newToken;
    expect(await errCode(verifyCustomer(c.slug, tok, blocked.brandId, blocked.mobile, 'ip-a'))).toBe('INVALID_VERIFICATION');
    expect(await errCode(verifyCustomer(c.slug, tok, elsewhere.brandId, elsewhere.mobile, 'ip-b'))).toBe('INVALID_VERIFICATION');
  });

  it('T04 leading zeros are significant in Brand ID and +66 / dashed phones normalise to the same record', async () => {
    const c = await makeCampaign();
    const cust = await makeCustomer(c, 1, { brandId: `000${Date.now()}`, mobile: `089${String(Date.now()).slice(-7)}` });
    const tok = async () => (await acceptTerms(c.slug, null, 'V1')).newToken;
    const stripped = cust.brandId.replace(/^0+/, '');
    expect(await errCode(verifyCustomer(c.slug, await tok(), stripped, cust.mobile, 'ip-z1'))).toBe('INVALID_VERIFICATION');
    const plus66 = `+66${cust.mobile.slice(1)}`;
    const dashed = `${cust.mobile.slice(0, 3)}-${cust.mobile.slice(3, 6)}-${cust.mobile.slice(6)}`;
    expect((await verifyCustomer(c.slug, await tok(), cust.brandId, plus66, 'ip-z2')).remaining).toBe(1);
    expect((await verifyCustomer(c.slug, await tok(), ` ${cust.brandId} `, dashed, 'ip-z3')).remaining).toBe(1);
  });

  it('T05 repeated attempts are throttled with a generic 429 (shared store)', async () => {
    const c = await makeCampaign();
    const cust = await makeCustomer(c);
    const tok = (await acceptTerms(c.slug, null, 'V1')).newToken;
    const codes: string[] = [];
    for (let i = 0; i < 14; i++) codes.push(await errCode(verifyCustomer(c.slug, tok, cust.brandId, '0800000000x', 'ip-rl')));
    expect(codes.slice(0, 8).every((x) => x === 'INVALID_VERIFICATION')).toBe(true);
    expect(codes.at(-1)).toBe('RATE_LIMITED');
    // even the CORRECT pair is refused while throttled, and buckets hold only hashes
    expect(await errCode(verifyCustomer(c.slug, tok, cust.brandId, cust.mobile, 'ip-rl'))).toBe('RATE_LIMITED');
    const leak = await pool().query(`SELECT 1 FROM rate_limits WHERE bucket LIKE '%' || $1 || '%' OR bucket LIKE '%ip-rl%'`, [cust.brandId]);
    expect(leak.rowCount).toBe(0);
  });
});

describe('campaign window', () => {
  it('T06 before start: no verification, no intent, no draw', async () => {
    const c = await makeCampaign({ startOffsetDays: 5, endOffsetDays: 30 });
    const cust = await makeCustomer(c);
    const tok = (await acceptTerms(c.slug, null, 'V1')).newToken;
    expect(await errCode(verifyCustomer(c.slug, tok, cust.brandId, cust.mobile, 'ip-cs'))).toBe('COMING_SOON');
    expect((await meState(c.id, cust.id)).status).toBe('CAMPAIGN_NOT_ACTIVE');
  });

  it('T06 after end: an intent issued while active can no longer allocate', async () => {
    const c = await makeCampaign();
    const cust = await makeCustomer(c);
    await signIn(c, cust);
    const me = await meState(c.id, cust.id);
    expect(me.status).toBe('CAN_DRAW');
    await pool().query(`UPDATE campaigns SET end_at_exclusive = now() - interval '1 second' WHERE id = $1`, [c.id]);
    expect(await errCode(performDraw({ campaignId: c.id, customerId: cust.id, intentId: me.intentId!, idempotencyKey: idemKey(), giftNo: 1 }))).toBe('CAMPAIGN_NOT_ACTIVE');
    expect((await meState(c.id, cust.id)).status).toBe('CAMPAIGN_NOT_ACTIVE');
    const n = await pool().query(`SELECT count(*)::int AS n FROM draws WHERE campaign_id = $1`, [c.id]);
    expect(n.rows[0].n).toBe(0);
    // paused / maintenance also stop draws
    await pool().query(`UPDATE campaigns SET end_at_exclusive = now() + interval '1 day', status = 'PAUSED' WHERE id = $1`, [c.id]);
    expect(await errCode(performDraw({ campaignId: c.id, customerId: cust.id, intentId: me.intentId!, idempotencyKey: idemKey(), giftNo: 1 }))).toBe('CAMPAIGN_NOT_ACTIVE');
  });

  it('T20 after the campaign ended, an owner with a committed result can verify and recover it; others cannot enter', async () => {
    const c = await makeCampaign();
    const winner = await makeCustomer(c, 2);
    const never = await makeCustomer(c, 1);
    await signIn(c, winner);
    const first = await drawOnce(c, winner);
    await pool().query(`UPDATE campaigns SET status = 'ENDED' WHERE id = $1`, [c.id]);

    const tok = (await acceptTerms(c.slug, null, 'V1')).newToken;
    const v = await verifyCustomer(c.slug, tok, winner.brandId, winner.mobile, 'ip-rec');
    expect(v.hasHistory).toBe(true);
    const results = await ownResults(pool(), c.id, winner.id);
    expect(results.results.map((r) => r.reference)).toEqual([first.result.reference]);
    // remaining chance exists but NO new intent is issued after the end
    const me = await meState(c.id, winner.id);
    expect(me.intentId).toBeNull();
    expect(['RESULT_PENDING', 'CAMPAIGN_NOT_ACTIVE']).toContain(me.status);
    const tok2 = (await acceptTerms(c.slug, null, 'V1')).newToken;
    expect(await errCode(verifyCustomer(c.slug, tok2, never.brandId, never.mobile, 'ip-rec2'))).toBe('INVALID_VERIFICATION');
  });
});

describe('result history access', () => {
  it('T19 an expired, revoked or forged session discloses nothing; a reference never works for another owner or campaign', async () => {
    const c = await makeCampaign();
    const other = await makeCampaign();
    const a = await makeCustomer(c);
    const b = await makeCustomer(c);
    const tokenA = await signIn(c, a);
    const tokenB = await signIn(c, b);
    const drawn = await drawOnce(c, a);
    const ref = drawn.result.reference;

    // The owner with a live session reads the result.
    const live = await findSession(pool(), tokenA, c.id);
    expect(live?.customerId).toBe(a.id);
    expect((await ownResult(pool(), c.id, a.id, ref))?.reference).toBe(ref);

    // Wrong owner / wrong campaign / fabricated reference: nothing, indistinguishable from "not found".
    const sb = await findSession(pool(), tokenB, c.id);
    expect(await ownResult(pool(), c.id, sb!.customerId!, ref)).toBeNull();
    expect(await ownResult(pool(), other.id, a.id, ref)).toBeNull();
    expect(await ownResult(pool(), c.id, a.id, 'MOCK-0000-0000-0000')).toBeNull();
    expect(await ownResults(pool(), c.id, b.id)).toEqual({ results: [], sealed: [] });
    // A session is bound to its campaign.
    expect(await findSession(pool(), tokenA, other.id)).toBeNull();

    // Expired session: no longer resolves (the routes answer 401 SESSION_EXPIRED before any lookup).
    await pool().query(`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE id = $1`, [live!.id]);
    expect(await findSession(pool(), tokenA, c.id)).toBeNull();
    // Revoked and forged tokens behave the same.
    await pool().query(`UPDATE sessions SET revoked_at = now() WHERE id = $1`, [sb!.id]);
    expect(await findSession(pool(), tokenB, c.id)).toBeNull();
    expect(await findSession(pool(), 'forged-token', c.id)).toBeNull();
    expect(await findSession(pool(), null, c.id)).toBeNull();
    // Only a hash of the token is stored.
    const raw = await pool().query(`SELECT count(*)::int AS n FROM sessions WHERE token_hash = $1`, [tokenA]);
    expect(raw.rows[0].n).toBe(0);
  });
});
