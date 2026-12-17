import 'server-only';
import { pool, withTx } from '../db/pool';
import { newId } from '../crypto';
import { ApiError, fail } from '../errors';
import { campaignById } from '../campaigns';
import { writeAudit } from '../audit/audit';
import type { AdminCtx } from '../auth/admin';
import { effectiveOdds } from './pool';
import { isAllowedAsset } from '@/themes/registry';

export interface RewardInput {
  name: string; displayValue: string; conditions: string; imagePath?: string | null; tier?: string | null;
  weight: number; stockTotal: number; locked?: boolean; active?: boolean; visible?: boolean;
}
interface RewardRow {
  id: string; name: string; display_value: string; conditions: string; image_path: string | null; tier: string | null;
  weight: number; stock_total: number; stock_remaining: number; locked: boolean; active: boolean; visible: boolean; version: number;
}

function view(r: RewardRow, odds: number) {
  return { id: r.id, name: r.name, displayValue: r.display_value, conditions: r.conditions, imagePath: r.image_path, tier: r.tier, weight: r.weight,
    stockTotal: r.stock_total, stockRemaining: r.stock_remaining, issued: r.stock_total - r.stock_remaining,
    locked: r.locked, active: r.active, visible: r.visible, version: r.version, effectivePercent: odds };
}

export async function listRewards(campaignId: string) {
  const c = await campaignById(pool(), campaignId);
  if (!c) throw fail(404, 'NOT_FOUND');
  const r = await pool().query<RewardRow>(`SELECT * FROM rewards WHERE campaign_id = $1 ORDER BY created_at, id`, [campaignId]);
  const odds = effectiveOdds(r.rows.map((x) => ({ id: x.id, weight: x.weight, stockRemaining: x.stock_remaining, locked: x.locked, active: x.active })),
    c.reward_mode === 'ALLOW_NO_REWARD' ? c.no_reward_weight : null);
  return { rewardMode: c.reward_mode, redistribution: c.redistribution, noRewardPercent: odds.noReward, configVersion: c.config_version,
    note: 'Effective % is the current chance per draw over eligible rewards (active, unlocked, weight>0, stock>0). It is not a guaranteed outcome.',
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
    await tx.query(
      `INSERT INTO rewards(id, campaign_id, name, display_value, conditions, image_path, tier, weight, stock_total, stock_remaining, locked, active, visible)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10,$11,$12)`,
      [id, c.id, input.name, input.displayValue, input.conditions, input.imagePath ?? null, input.tier ?? null, input.weight, input.stockTotal,
        input.locked ?? false, input.active ?? false, input.visible ?? true]);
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
    };
    await tx.query(
      `UPDATE rewards SET name=$3, display_value=$4, conditions=$5, image_path=$6, tier=$7, weight=$8, stock_total=$9, stock_remaining=$10, locked=$11, active=$12, visible=$13, version = version + 1
       WHERE id = $1 AND campaign_id = $2`,
      [rewardId, c.id, next.name, next.display_value, next.conditions, next.image_path, next.tier, next.weight, next.stock_total, next.stock_remaining, next.locked, next.active, next.visible]);
    const v = await tx.query<{ config_version: number }>(`UPDATE campaigns SET config_version = config_version + 1 WHERE id = $1 RETURNING config_version`, [c.id]);
    const delta: Record<string, { from: unknown; to: unknown }> = {};
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (next[k] !== cur[k]) delta[k] = { from: cur[k], to: next[k] };
    await writeAudit(tx, { campaignId: c.id, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: 'REWARD_UPDATED', entityType: 'reward', entityId: rewardId,
      changes: { delta, version: cur.version + 1, configVersion: v.rows[0]!.config_version }, reason });
    return { id: rewardId, version: cur.version + 1 };
  });
}
