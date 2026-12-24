import 'server-only';
import { maskBrandId, maskMobile } from '@/lib/phone';
import { pool } from './db/pool';
import { has, type AdminCtx } from './auth/admin';

/**
 * Aggregates only — no PII. Definitions (docs/01):
 *  eligibleCustomers = eligibilities with status ELIGIBLE; participants = distinct customers with ≥1 committed draw;
 *  usedChances = Σ used_chances; draws = committed draws; coupons = draws with outcome COUPON; noReward separate;
 *  stock: per reward total/remaining, locked shown separately.
 */
export async function dashboard(ctx: AdminCtx, range: { from?: string | null; to?: string | null }) {
  const id = ctx.campaignId;
  const db = pool();
  const args = [id, range.from || null, range.to || null];
  const win = `AND ($2::timestamptz IS NULL OR created_at >= $2) AND ($3::timestamptz IS NULL OR created_at < $3)`;
  const claims = await db.query<{ claim_status: string; n: number }>(`SELECT claim_status, count(*)::int AS n FROM draws WHERE campaign_id = $1 ${win} GROUP BY claim_status`, args);
  const claimCounts = Object.fromEntries(claims.rows.map((r) => [r.claim_status, r.n]));
  if (!has(ctx, 'dashboard.full')) return { limited: true as const, claims: claimCounts };

  const [elig, draws, stock, trend, recent] = await Promise.all([
    db.query<{ eligible: number; total_chances: number; used_chances: number }>(
      `SELECT count(*) FILTER (WHERE status = 'ELIGIBLE')::int AS eligible, COALESCE(sum(total_chances),0)::int AS total_chances, COALESCE(sum(used_chances),0)::int AS used_chances FROM eligibilities WHERE campaign_id = $1`, [id]),
    db.query<{ draws: number; participants: number; coupons: number; no_reward: number }>(
      `SELECT count(*)::int AS draws, count(DISTINCT customer_id)::int AS participants, count(*) FILTER (WHERE outcome = 'COUPON')::int AS coupons,
              count(*) FILTER (WHERE outcome = 'NO_REWARD')::int AS no_reward FROM draws WHERE campaign_id = $1 ${win}`, args),
    db.query(`SELECT id, name, display_value AS "displayValue", stock_total AS "stockTotal", stock_remaining AS "stockRemaining", stock_total - stock_remaining AS issued, locked, active FROM rewards WHERE campaign_id = $1 ORDER BY created_at, id`, [id]),
    db.query(`SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'Asia/Bangkok'), 'YYYY-MM-DD') AS day, count(*)::int AS draws, count(DISTINCT customer_id)::int AS participants
              FROM draws WHERE campaign_id = $1 ${win} GROUP BY 1 ORDER BY 1`, args),
    db.query(`SELECT a.action, a.entity_type AS "entityType", a.created_at AS "createdAt", u.auth_subject AS actor FROM audit_events a JOIN admin_users u ON u.id = a.admin_id
              WHERE a.campaign_id = $1 AND a.action NOT IN ('ACCESS_DENIED','WINNER_VIEWED','WINNER_PII_VIEWED','CUSTOMER_SEARCH','CUSTOMER_PII_VIEWED') ORDER BY a.created_at DESC LIMIT 8`, [id]),
  ]);
  const e = elig.rows[0]!, d = draws.rows[0]!;
  return {
    limited: false as const,
    eligibleCustomers: e.eligible, totalChances: e.total_chances, usedChances: e.used_chances,
    participants: d.participants, draws: d.draws, coupons: d.coupons, noReward: d.no_reward,
    stock: stock.rows, stockRemainingAvailable: stock.rows.filter((r) => !r.locked && r.active).reduce((n: number, r) => n + Number(r.stockRemaining), 0),
    stockRemainingLocked: stock.rows.filter((r) => r.locked || !r.active).reduce((n: number, r) => n + Number(r.stockRemaining), 0),
    claims: claimCounts, trend: trend.rows, recentActions: recent.rows,
  };
}

export async function auditLog(ctx: AdminCtx, f: { action?: string | null; actor?: string | null; from?: string | null; to?: string | null; cursor?: string | null; limit?: number }) {
  const all = has(ctx, 'audit.viewAll');
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 200);
  const cursor = f.cursor && /^\d{4}-.*\|[0-9a-f-]{36}$/.test(f.cursor) ? f.cursor.split('|') : null;
  const r = await pool().query<{ id: string; action: string; entityType: string; entityId: string | null; changes: unknown; reason: string | null; createdAt: Date; actor: string | null; roles: string | null; cur: string; m_mobile: string | null; m_brand: string | null; m_nick: string | null }>(
    `SELECT a.id, a.action, a.entity_type AS "entityType", a.entity_id AS "entityId", a.redacted_changes AS changes, a.reason, a.created_at AS "createdAt",
            COALESCE(u.auth_subject, 'system/customer') AS actor, a.actor_roles AS roles, to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cur,
            cu.normalized_mobile AS m_mobile, cu.brand_id AS m_brand, cu.nickname AS m_nick
     FROM audit_events a LEFT JOIN admin_users u ON u.id = a.admin_id
       LEFT JOIN draws d ON a.entity_type = 'draw' AND d.campaign_id = a.campaign_id AND d.reference_id = a.entity_id
       LEFT JOIN customers cu ON cu.id = COALESCE(d.customer_id, CASE WHEN a.entity_type IN ('eligibility', 'customer') AND a.entity_id ~ '^[0-9a-fA-F-]{36}$' THEN a.entity_id::uuid END)
     WHERE a.campaign_id = $1 AND ($2::uuid IS NULL OR a.admin_id = $2) AND ($3::text IS NULL OR a.action = $3) AND ($4::text IS NULL OR u.auth_subject = $4)
       AND ($5::timestamptz IS NULL OR a.created_at >= $5) AND ($6::timestamptz IS NULL OR a.created_at < $6)
       AND ($7::timestamptz IS NULL OR (a.created_at, a.id) < ($7, $8::uuid))
     ORDER BY a.created_at DESC, a.id DESC LIMIT $9`,
    [ctx.campaignId, all ? null : ctx.admin.id, f.action || null, f.actor?.trim().toLowerCase() || null, f.from || null, f.to || null, cursor?.[0] ?? null, cursor?.[1] ?? null, limit + 1]);
  const page = r.rows.slice(0, limit);
  const last = page[page.length - 1];
  // The member an entry is about is looked up when the list is read and is never written into the trail itself.
  // Full phone / ID only with customers.pii; everyone else gets the masked form. The nickname is shown only with customers.pii.
  const full = has(ctx, 'customers.pii');
  return { scope: all ? 'all' : 'own', memberMasked: !full,
    items: page.map(({ cur: _cur, m_mobile, m_brand, m_nick, ...rest }) => ({ ...rest,
      member: m_mobile && m_brand ? { mobile: full ? m_mobile : maskMobile(m_mobile), brandId: full ? m_brand : maskBrandId(m_brand), nickname: full ? m_nick : null } : null })), nextCursor: r.rows.length > limit && last ? `${last.cur}|${last.id}` : null };
}
