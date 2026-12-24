import 'server-only';
import { pool, withTx } from './db/pool';
import { ApiError, fail } from './errors';
import { campaignById } from './campaigns';
import { writeAudit } from './audit/audit';
import { has, type AdminCtx } from './auth/admin';
import { cleanBrandId, maskBrandId, maskMobile, normalizeMobile } from '@/lib/phone';
import { parseConfig } from './settings/config';
import { phoneMemberId } from './imports/parse';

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

/**
 * Adds ONE member by hand (24 Dec 2026), with the same rules as a file import: it only ever inserts a new customer and a new
 * eligibility, never changes an existing member, and refuses anything the import would send to conflict review.
 * The ID may be left empty only in a campaign that verifies by phone (an internal ID is derived from the phone).
 */
export async function addMember(ctx: AdminCtx, input: { mobile: string; brandId?: string | null; totalChances?: number; reason: string }, requestId: string) {
  const mobile = normalizeMobile(input.mobile);
  if (!mobile) throw new ApiError(422, 'INVALID_MOBILE', 'Mobile number is not a valid Thai mobile number.');
  const typedId = input.brandId?.trim() ? cleanBrandId(input.brandId) : null;
  if (input.brandId?.trim() && !typedId) throw new ApiError(422, 'INVALID_BRAND_ID', 'ID is not valid.');
  return withTx(async (tx) => {
    const c = await campaignById(tx, ctx.campaignId, true);
    if (!c) throw fail(404, 'NOT_FOUND');
    const cfg = parseConfig(c.config);
    const phoneOnly = cfg.verifyBy === 'PHONE';
    if (!typedId && !phoneOnly) throw new ApiError(422, 'ID_REQUIRED', 'This campaign needs an ID for every member.');
    // Phone campaign, no ID typed: the phone is the member, so a phone the system already knows (one record) is reused as it is.
    const known = !typedId && phoneOnly ? (await tx.query<{ brand_id: string }>(`SELECT brand_id FROM customers WHERE normalized_mobile = $1 LIMIT 2`, [mobile])).rows : [];
    const brandId = typedId ?? (known.length === 1 ? known[0]!.brand_id : phoneMemberId(mobile));
    const chances = input.totalChances ?? cfg.defaultChances ?? null;
    if (chances === null) throw new ApiError(422, 'CHANCES_REQUIRED', 'Number of chances is required (the campaign has no default).');
    if (chances < (cfg.importPolicy?.allowZeroChances ? 0 : 1)) throw new ApiError(422, 'CHANCES_REQUIRED', 'Number of chances must be at least 1.');

    const same = (await tx.query<{ id: string; normalized_mobile: string; member: boolean }>(
      `SELECT cu.id, cu.normalized_mobile, EXISTS (SELECT 1 FROM eligibilities e WHERE e.customer_id = cu.id AND e.campaign_id = $2) AS member
       FROM customers cu WHERE cu.brand_id = $1 FOR UPDATE`, [brandId, c.id])).rows[0];
    if (same && same.normalized_mobile !== mobile) throw new ApiError(409, 'PHONE_MISMATCH_EXISTING', 'This ID is already registered with a different phone number.');
    if (same?.member) throw new ApiError(409, 'ALREADY_MEMBER', 'This member is already in the campaign.');
    const others = (await tx.query<{ member: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM eligibilities e WHERE e.customer_id = cu.id AND e.campaign_id = $3) AS member
       FROM customers cu WHERE cu.normalized_mobile = $1 AND cu.brand_id <> $2`, [mobile, brandId, c.id])).rows;
    if (phoneOnly && others.some((o) => o.member)) throw new ApiError(409, 'PHONE_ALREADY_MEMBER', 'This phone number is already a member of the campaign.');
    if (others.length && (cfg.importPolicy?.sameMobileMultipleIds ?? 'CONFLICT') === 'CONFLICT') throw new ApiError(409, 'SAME_MOBILE_MULTIPLE_IDS', 'This phone number is already registered with a different ID.');

    const customerId = same?.id ?? (await tx.query<{ id: string }>(
      `INSERT INTO customers(id, brand_id, normalized_mobile, source) VALUES (gen_random_uuid(), $1, $2, 'manual') RETURNING id`, [brandId, mobile])).rows[0]!.id;
    await tx.query(`INSERT INTO eligibilities(campaign_id, customer_id, total_chances) VALUES ($1, $2, $3)`, [c.id, customerId, chances]);
    // No phone number or ID in the audit trail: the entity id points at the member.
    await writeAudit(tx, { campaignId: c.id, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: 'MEMBER_ADDED', entityType: 'eligibility', entityId: customerId,
      changes: { totalChances: chances, idTyped: typedId !== null, newCustomer: !same }, reason: input.reason });
    return { customerId, totalChances: chances, idTyped: typedId !== null };
  });
}

/**
 * Changes the account ID of ONE existing member (24 Dec 2026). The phone, chances and results are not touched. Refused when the
 * ID belongs to someone else, or when the member is also in another campaign (the ID is shared, so it must be changed there on purpose).
 * The audit entry keeps masked IDs only.
 */
export async function changeMemberId(ctx: AdminCtx, customerId: string, input: { brandId: string; reason: string }, requestId: string) {
  const next = cleanBrandId(input.brandId);
  if (!next) throw new ApiError(422, 'INVALID_BRAND_ID', 'ID is not valid.');
  return withTx(async (tx) => {
    const c = await campaignById(tx, ctx.campaignId, true);
    if (!c) throw fail(404, 'NOT_FOUND');
    const cu = (await tx.query<{ brand_id: string }>(
      `SELECT cu.brand_id FROM customers cu JOIN eligibilities e ON e.customer_id = cu.id AND e.campaign_id = $1 WHERE cu.id = $2 FOR UPDATE OF cu`, [c.id, customerId])).rows[0];
    if (!cu) throw fail(404, 'NOT_FOUND');
    if (cu.brand_id === next) throw new ApiError(422, 'ID_UNCHANGED', 'This is already the ID of the member.');
    const elsewhere = await tx.query(`SELECT 1 FROM eligibilities WHERE customer_id = $1 AND campaign_id <> $2 LIMIT 1`, [customerId, c.id]);
    if (elsewhere.rowCount) throw new ApiError(409, 'MEMBER_IN_OTHER_CAMPAIGN', 'This member is also in another campaign, so the ID cannot be changed from here.');
    const taken = await tx.query(`SELECT 1 FROM customers WHERE brand_id = $1 AND id <> $2`, [next, customerId]);
    if (taken.rowCount) throw new ApiError(409, 'ID_IN_USE', 'This ID already belongs to another member.');
    await tx.query(`UPDATE customers SET brand_id = $2 WHERE id = $1`, [customerId, next]);
    await writeAudit(tx, { campaignId: c.id, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: 'MEMBER_ID_CHANGED', entityType: 'eligibility', entityId: customerId,
      changes: { brandId: { from: maskBrandId(cu.brand_id), to: maskBrandId(next) } }, reason: input.reason });
    return { customerId, brandId: has(ctx, 'customers.pii') ? next : maskBrandId(next) };
  });
}
