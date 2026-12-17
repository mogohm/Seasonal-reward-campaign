import 'server-only';
import { pool, withTx } from './db/pool';
import { ApiError, fail } from './errors';
import { campaignById } from './campaigns';
import { writeAudit } from './audit/audit';
import { has, type AdminCtx } from './auth/admin';
import { cleanBrandId, maskBrandId, maskMobile, normalizeMobile } from '@/lib/phone';

/** Exact-match search only (Brand ID or normalised mobile) — no fuzzy/prefix search that could be used to harvest PII. */
export async function listCustomers(ctx: AdminCtx, opts: { q?: string | null; cursor?: string | null; limit?: number }) {
  const full = has(ctx, 'customers.pii');
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const q = opts.q?.trim() || null;
  const mobile = q ? normalizeMobile(q) : null;
  const id = q ? cleanBrandId(q) : null;
  const r = await pool().query<{ id: string; brand_id: string; normalized_mobile: string; total_chances: number; used_chances: number; status: string; version: number }>(
    `SELECT cu.id, cu.brand_id, cu.normalized_mobile, e.total_chances, e.used_chances, e.status, e.version
     FROM eligibilities e JOIN customers cu ON cu.id = e.customer_id
     WHERE e.campaign_id = $1 AND (NOT $2::boolean OR cu.brand_id = $3::text OR cu.normalized_mobile = $4::text) AND ($5::uuid IS NULL OR cu.id > $5)
     ORDER BY cu.id LIMIT $6`, [ctx.campaignId, q !== null, id, mobile, opts.cursor ?? null, limit + 1]);
  const page = r.rows.slice(0, limit);
  if (q) await writeAudit(pool(), { campaignId: ctx.campaignId, adminId: ctx.admin.id, roles: ctx.roles, action: 'CUSTOMER_SEARCH', entityType: 'customer', changes: { matches: page.length } });
  return {
    masked: !full,
    items: page.map((x) => ({ customerId: x.id, brandId: full ? x.brand_id : maskBrandId(x.brand_id), mobile: full ? x.normalized_mobile : maskMobile(x.normalized_mobile),
      totalChances: x.total_chances, usedChances: x.used_chances, remaining: x.total_chances - x.used_chances, status: x.status, version: x.version })),
    nextCursor: r.rows.length > limit ? page[page.length - 1]!.id : null,
  };
}

export async function customerDetail(ctx: AdminCtx, customerId: string) {
  const full = has(ctx, 'customers.pii');
  const r = await pool().query<{ id: string; brand_id: string; normalized_mobile: string; total_chances: number; used_chances: number; status: string; version: number; source: string | null }>(
    `SELECT cu.id, cu.brand_id, cu.normalized_mobile, cu.source, e.total_chances, e.used_chances, e.status, e.version
     FROM eligibilities e JOIN customers cu ON cu.id = e.customer_id WHERE e.campaign_id = $1 AND cu.id = $2`, [ctx.campaignId, customerId]);
  const x = r.rows[0];
  if (!x) throw fail(404, 'NOT_FOUND');
  const d = await pool().query(
    `SELECT reference_id AS reference, chance_no AS "chanceNo", outcome, claim_status AS "claimStatus", reward_snapshot->>'name' AS "rewardName",
            reward_snapshot->>'displayValue' AS "displayValue", created_at AS "createdAt" FROM draws WHERE campaign_id = $1 AND customer_id = $2 ORDER BY chance_no`, [ctx.campaignId, customerId]);
  const adj = await pool().query(
    `SELECT a.created_at AS "createdAt", a.redacted_changes AS changes, a.reason, u.auth_subject AS actor FROM audit_events a LEFT JOIN admin_users u ON u.id = a.admin_id
     WHERE a.campaign_id = $1 AND a.entity_type = 'eligibility' AND a.entity_id = $2 ORDER BY a.created_at DESC LIMIT 50`, [ctx.campaignId, customerId]);
  if (full) await writeAudit(pool(), { campaignId: ctx.campaignId, adminId: ctx.admin.id, roles: ctx.roles, action: 'CUSTOMER_PII_VIEWED', entityType: 'customer', entityId: customerId });
  return { masked: !full, customerId: x.id, brandId: full ? x.brand_id : maskBrandId(x.brand_id), mobile: full ? x.normalized_mobile : maskMobile(x.normalized_mobile),
    totalChances: x.total_chances, usedChances: x.used_chances, remaining: x.total_chances - x.used_chances, status: x.status, version: x.version, draws: d.rows, adjustments: adj.rows };
}

/** Explicit, audited entitlement adjustment — the only way to change total_chances or block a customer after import. */
export async function adjustEligibility(ctx: AdminCtx, customerId: string, input: { totalChances?: number; status?: 'ELIGIBLE' | 'BLOCKED'; expectedVersion: number; reason: string }, requestId: string) {
  return withTx(async (tx) => {
    const c = await campaignById(tx, ctx.campaignId, true);
    if (!c) throw fail(404, 'NOT_FOUND');
    const e = (await tx.query<{ total_chances: number; used_chances: number; status: string; version: number }>(
      `SELECT total_chances, used_chances, status, version FROM eligibilities WHERE campaign_id = $1 AND customer_id = $2 FOR UPDATE`, [c.id, customerId])).rows[0];
    if (!e) throw fail(404, 'NOT_FOUND');
    if (e.version !== input.expectedVersion) throw new ApiError(409, 'VERSION_CONFLICT', 'This record changed (for example the customer just used a chance). Reload and try again.', { currentVersion: e.version });
    const total = input.totalChances ?? e.total_chances;
    const status = input.status ?? e.status;
    if (total < e.used_chances) throw new ApiError(422, 'BELOW_USED', `Total chances cannot be below the ${e.used_chances} already used.`);
    await tx.query(`UPDATE eligibilities SET total_chances = $3, status = $4, version = version + 1 WHERE campaign_id = $1 AND customer_id = $2`, [c.id, customerId, total, status]);
    await writeAudit(tx, { campaignId: c.id, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: 'ELIGIBILITY_ADJUSTED', entityType: 'eligibility', entityId: customerId,
      changes: { totalChances: { from: e.total_chances, to: total }, status: { from: e.status, to: status }, usedChances: e.used_chances, version: e.version + 1 }, reason: input.reason });
    return { version: e.version + 1, totalChances: total, status };
  });
}
