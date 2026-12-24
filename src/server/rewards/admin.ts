import 'server-only';
import { pool, withTx } from '../db/pool';
import { newId } from '../crypto';
import { ApiError, fail } from '../errors';
import { campaignById } from '../campaigns';
import { writeAudit } from '../audit/audit';
import type { AdminCtx } from '../auth/admin';
import { effectiveOdds } from './pool';
import { parseConfig } from '../settings/config';
import { isAllowedAsset } from '@/themes/registry';

export interface RewardInput {
  name: string; displayValue: string; conditions: string; imagePath?: string | null; tier?: string | null;
  weight: number; stockTotal: number; locked?: boolean; active?: boolean; visible?: boolean;
  /** Release window (ISO date-time, inclusive start / exclusive end) and the most that may go out per campaign day. null = no limit. */
  availableFrom?: string | null; availableUntil?: string | null; dailyCap?: number | null;
}
interface RewardRow {
  id: string; name: string; display_value: string; conditions: string; image_path: string | null; tier: string | null;
  weight: number; stock_total: number; stock_remaining: number; locked: boolean; active: boolean; visible: boolean; version: number;
  available_from: Date | null; available_until: Date | null; daily_cap: number | null; in_window?: boolean; issued_today?: number;
}
const availableNow = (r: RewardRow): boolean => r.in_window !== false && (r.daily_cap === null || (r.issued_today ?? 0) < r.daily_cap);
function checkWindow(from: Date | null, until: Date | null): void {
  if (from && until && until <= from) throw new ApiError(422, 'VALIDATION', 'The release window must end after it starts.');
}

function view(r: RewardRow, odds: number) {
  return { id: r.id, name: r.name, displayValue: r.display_value, conditions: r.conditions, imagePath: r.image_path, tier: r.tier, weight: r.weight,
    stockTotal: r.stock_total, stockRemaining: r.stock_remaining, issued: r.stock_total - r.stock_remaining,
    locked: r.locked, active: r.active, visible: r.visible, version: r.version, effectivePercent: odds,
    availableFrom: r.available_from?.toISOString() ?? null, availableUntil: r.available_until?.toISOString() ?? null, dailyCap: r.daily_cap,
    issuedToday: r.issued_today ?? 0, availableNow: availableNow(r) };
}

export async function listRewards(campaignId: string) {
  const c = await campaignById(pool(), campaignId);
  if (!c) throw fail(404, 'NOT_FOUND');
  const r = await pool().query<RewardRow>(
    `SELECT r.*, ((r.available_from IS NULL OR r.available_from <= now()) AND (r.available_until IS NULL OR now() < r.available_until)) AS in_window,
            (SELECT count(*)::int FROM draws d WHERE d.campaign_id = r.campaign_id AND d.reward_id = r.id
               AND d.created_at >= (date_trunc('day', now() AT TIME ZONE $2) AT TIME ZONE $2)) AS issued_today
     FROM rewards r WHERE r.campaign_id = $1 ORDER BY r.created_at, r.id`, [campaignId, parseConfig(c.config).timezone ?? 'Asia/Bangkok']);
  const odds = effectiveOdds(r.rows.map((x) => ({ id: x.id, weight: x.weight, stockRemaining: x.stock_remaining, locked: x.locked, active: x.active, available: availableNow(x) })),
    c.reward_mode === 'ALLOW_NO_REWARD' ? c.no_reward_weight : null, c.redistribution === 'TO_NO_REWARD' ? 'TO_NO_REWARD' : 'RENORMALIZE');
  return { rewardMode: c.reward_mode, redistribution: c.redistribution, noRewardPercent: odds.noReward, noRewardWeight: c.reward_mode === 'ALLOW_NO_REWARD' ? (c.no_reward_weight ?? 0) : 0, configVersion: c.config_version,
    note: 'Effective % is the chance per draw right now over rewards that can be drawn (active, unlocked, weight>0, stock>0, inside the release window, under today\'s cap). It is not a guaranteed outcome.',
    rewards: r.rows.map((x) => view(x, odds.byReward[x.id] ?? 0)) };
}

function checkImage(p: string | null | undefined): void {
  if (p !== null && p !== undefined && !isAllowedAsset(p)) throw new ApiError(422, 'VALIDATION', 'Image path is not in the asset allowlist.');
}

/** Reward/stock writes take the campaign lock first (same order as the draw) and bump the config version. */
export async function createReward(ctx: AdminCtx, input: RewardInput, reason: string, requestId: string) {
  checkImage(input.imagePath);
  return withTx(async (tx) => {
    const c = await campaignById(tx, ctx.campaignId, true);
    if (!c) throw fail(404, 'NOT_FOUND');
    const id = newId();
    const from = input.availableFrom ? new Date(input.availableFrom) : null, until = input.availableUntil ? new Date(input.availableUntil) : null;
    checkWindow(from, until);
    await tx.query(
      `INSERT INTO rewards(id, campaign_id, name, display_value, conditions, image_path, tier, weight, stock_total, stock_remaining, locked, active, visible, available_from, available_until, daily_cap)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10,$11,$12,$13,$14,$15)`,
      [id, c.id, input.name, input.displayValue, input.conditions, input.imagePath ?? null, input.tier ?? null, input.weight, input.stockTotal,
        input.locked ?? false, input.active ?? false, input.visible ?? true, from, until, input.dailyCap ?? null]);
    const v = await tx.query<{ config_version: number }>(`UPDATE campaigns SET config_version = config_version + 1 WHERE id = $1 RETURNING config_version`, [c.id]);
    await writeAudit(tx, { campaignId: c.id, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: 'REWARD_CREATED', entityType: 'reward', entityId: id,
      changes: { after: input, configVersion: v.rows[0]!.config_version }, reason });
    return { id };
  });
}

export async function updateReward(ctx: AdminCtx, rewardId: string, expectedVersion: number, changes: Partial<RewardInput>, reason: string, requestId: string) {
  checkImage(changes.imagePath);
  return withTx(async (tx) => {
    const c = await campaignById(tx, ctx.campaignId, true);
    if (!c) throw fail(404, 'NOT_FOUND');
    const cur = (await tx.query<RewardRow>(`SELECT * FROM rewards WHERE id = $1 AND campaign_id = $2 FOR UPDATE`, [rewardId, c.id])).rows[0];
    if (!cur) throw fail(404, 'NOT_FOUND');
    if (cur.version !== expectedVersion) throw new ApiError(409, 'VERSION_CONFLICT', 'This reward was changed by someone else. Reload and try again.', { currentVersion: cur.version });
    // Stock: admin edits the TOTAL. Issued quantity is preserved; remaining = newTotal - issued and may never go negative.
    const issued = cur.stock_total - cur.stock_remaining;
    const stockTotal = changes.stockTotal ?? cur.stock_total;
    if (stockTotal < issued) throw new ApiError(422, 'STOCK_BELOW_ISSUED', `Total stock cannot be below the ${issued} already issued.`, { issued });
    const next = {
      name: changes.name ?? cur.name, display_value: changes.displayValue ?? cur.display_value, conditions: changes.conditions ?? cur.conditions,
      image_path: changes.imagePath === undefined ? cur.image_path : changes.imagePath, tier: changes.tier === undefined ? cur.tier : changes.tier,
      weight: changes.weight ?? cur.weight, stock_total: stockTotal, stock_remaining: stockTotal - issued,
      locked: changes.locked ?? cur.locked, active: changes.active ?? cur.active, visible: changes.visible ?? cur.visible,
      available_from: changes.availableFrom === undefined ? cur.available_from : changes.availableFrom ? new Date(changes.availableFrom) : null,
      available_until: changes.availableUntil === undefined ? cur.available_until : changes.availableUntil ? new Date(changes.availableUntil) : null,
      daily_cap: changes.dailyCap === undefined ? cur.daily_cap : changes.dailyCap,
    };
    checkWindow(next.available_from, next.available_until);
    await tx.query(
      `UPDATE rewards SET name=$3, display_value=$4, conditions=$5, image_path=$6, tier=$7, weight=$8, stock_total=$9, stock_remaining=$10, locked=$11, active=$12, visible=$13, available_from=$14, available_until=$15, daily_cap=$16, version = version + 1
       WHERE id = $1 AND campaign_id = $2`,
      [rewardId, c.id, next.name, next.display_value, next.conditions, next.image_path, next.tier, next.weight, next.stock_total, next.stock_remaining, next.locked, next.active, next.visible, next.available_from, next.available_until, next.daily_cap]);
    const v = await tx.query<{ config_version: number }>(`UPDATE campaigns SET config_version = config_version + 1 WHERE id = $1 RETURNING config_version`, [c.id]);
    const delta: Record<string, { from: unknown; to: unknown }> = {};
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (String(next[k]) !== String(cur[k])) delta[k] = { from: cur[k], to: next[k] };
    await writeAudit(tx, { campaignId: c.id, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: 'REWARD_UPDATED', entityType: 'reward', entityId: rewardId,
      changes: { delta, version: cur.version + 1, configVersion: v.rows[0]!.config_version }, reason });
    return { id: rewardId, version: cur.version + 1 };
  });
}
