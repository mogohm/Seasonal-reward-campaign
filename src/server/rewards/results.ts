import 'server-only';
import { pool } from '../db/pool';
import { fail } from '../errors';
import { requirePublicCampaign } from '../campaigns';
import { parseConfig } from '../settings/config';
import { requireVerified } from '../auth/customer-session';
import { ownResult, ownResults } from './draw';
import type { ResultsBundle } from '@/lib/types';

/** Full Brand ID + mobile are returned ONLY here, to the verified owner's own session. */
export async function ownerBundle(slug: string, reference?: string): Promise<ResultsBundle> {
  const db = pool();
  const c = await requirePublicCampaign(db, slug);
  const s = await requireVerified(c.id);
  const o = await db.query<{ brand_id: string; normalized_mobile: string; nickname: string | null; remaining: number }>(
    `SELECT cu.brand_id, cu.normalized_mobile, cu.nickname, GREATEST(e.total_chances - e.used_chances, 0) AS remaining
     FROM customers cu JOIN eligibilities e ON e.customer_id = cu.id AND e.campaign_id = $1 WHERE cu.id = $2`, [c.id, s.customerId]);
  const owner = o.rows[0];
  if (!owner) throw fail(401, 'SESSION_EXPIRED');
  let results; let sealed: ResultsBundle['sealed'] = [];
  if (reference !== undefined) {
    // Wrong-owner and unknown references are indistinguishable (T19).
    const one = /^[A-Z0-9-]{8,40}$/.test(reference) ? await ownResult(db, c.id, s.customerId, reference) : null;
    if (!one) throw fail(404, 'NOT_FOUND');
    results = [one];
  } else {
    ({ results, sealed } = await ownResults(db, c.id, s.customerId));
  }
  return { owner: { brandId: owner.brand_id, mobile: owner.normalized_mobile, nickname: owner.nickname ?? null }, results, sealed, csUrl: parseConfig(c.config).csUrl ?? null, remaining: owner.remaining };
}
