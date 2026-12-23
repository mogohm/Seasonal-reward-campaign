import 'server-only';
import crypto from 'node:crypto';
import type { Db, Tx } from '../db/pool';
import { pgCode, pool, withTx } from '../db/pool';
import { newId, newReference } from '../crypto';
import { fail } from '../errors';
import { acceptsDraws, campaignById, type CampaignRow } from '../campaigns';
import { parseConfig } from '../settings/config';
import { customerAcceptedVersion } from '../eligibility/terms';
import { writeAudit } from '../audit/audit';
import { buildPool, pickByRoll, totalWeight } from './pool';
import type { DrawResponse, MeState, ResultView, SealedDraw } from '@/lib/types';

interface DrawRow {
  id: string; reference_id: string; campaign_id: string; customer_id: string; chance_no: number; intent_id: string;
  idempotency_key: string; reward_id: string | null; outcome: 'COUPON' | 'NO_REWARD'; claim_status: string;
  reward_snapshot: { name?: string; displayValue?: string; conditions?: string; imagePath?: string | null } | null;
  gift_no: number | null; created_at: Date; acknowledged_at: Date | null; revealed_at: Date | null;
}

const DRAW_SELECT = `SELECT d.*, i.acknowledged_at, i.revealed_at FROM draws d JOIN draw_intents i ON i.id = d.intent_id`;

export function toResultView(d: DrawRow): ResultView {
  const s = d.reward_snapshot ?? {};
  return {
    reference: d.reference_id, outcome: d.outcome,
    reward: d.outcome === 'COUPON' ? { name: s.name ?? '', displayValue: s.displayValue ?? '', conditions: s.conditions ?? '', imagePath: s.imagePath ?? null } : null,
    giftNo: d.gift_no, chanceNo: d.chance_no, createdAt: d.created_at.toISOString(), claimStatus: d.claim_status, acknowledged: d.acknowledged_at !== null,
  };
}

/** What the owner may know about a committed draw before tapping the mystery coupon: never the outcome or the reward. */
export function toSealedDraw(d: DrawRow): SealedDraw {
  return { reference: d.reference_id, giftNo: d.gift_no, chanceNo: d.chance_no, createdAt: d.created_at.toISOString(), revealed: d.revealed_at !== null };
}

/** Test-only seams. Routes never pass hooks; they exist so integration tests can inject failures (T14). */
export interface DrawHooks { beforeCommit?: () => void | Promise<void>; rng?: (totalWeight: number) => number }
export interface DrawInput { campaignId: string; customerId: string; intentId: string; idempotencyKey: string; giftNo: number | null }

async function remainingOf(db: Db, campaignId: string, customerId: string): Promise<number> {
  const r = await db.query<{ remaining: number }>(
    `SELECT GREATEST(total_chances - used_chances, 0) AS remaining FROM eligibilities WHERE campaign_id = $1 AND customer_id = $2`, [campaignId, customerId]);
  return r.rows[0]?.remaining ?? 0;
}

async function existingByIntent(db: Db, i: DrawInput): Promise<DrawRow | null> {
  // Owner-scoped: an intent id that belongs to someone else behaves exactly like an unknown intent.
  const r = await db.query<DrawRow>(`${DRAW_SELECT} WHERE d.intent_id = $1 AND d.campaign_id = $2 AND d.customer_id = $3`, [i.intentId, i.campaignId, i.customerId]);
  return r.rows[0] ?? null;
}

/**
 * The only place a reward is ever allocated. One transaction:
 *   lock campaign → replay check → validate → lock eligibility → lock eligible pool → crypto RNG
 *   → conditional stock decrement → conditional chance increment → insert draw + audit → COMMIT.
 * Correctness over throughput: allocation is serialised per campaign by the campaign row lock.
 */
export async function performDraw(input: DrawInput, hooks: DrawHooks = {}): Promise<DrawResponse> {
  try {
    return await withTx((tx) => drawInTx(tx, input, hooks));
  } catch (e) {
    if (pgCode(e) === '23505') {
      // Lost a uniqueness race: never re-roll. Return the committed draw if it is ours.
      const d = await existingByIntent(pool(), input);
      if (d) return { draw: toSealedDraw(d), remaining: await remainingOf(pool(), input.campaignId, input.customerId), replayed: true };
      throw fail(409, 'IDEMPOTENCY_KEY_REUSED');
    }
    throw e;
  }
}

async function drawInTx(tx: Tx, input: DrawInput, hooks: DrawHooks): Promise<DrawResponse> {
  // 1. Campaign lock serialises all allocation-affecting writes (draws, reward/stock/config edits).
  const c: CampaignRow | null = await campaignById(tx, input.campaignId, true);
  if (!c) throw fail(404, 'NOT_FOUND');

  // 2. Replay: same intent → same committed result, even if the campaign ended or terms changed since.
  const prior = await existingByIntent(tx, input);
  if (prior) return { draw: toSealedDraw(prior), remaining: await remainingOf(tx, c.id, input.customerId), replayed: true };
  const keyUse = await tx.query(`SELECT 1 FROM draws WHERE campaign_id = $1 AND customer_id = $2 AND idempotency_key = $3`, [c.id, input.customerId, input.idempotencyKey]);
  if (keyUse.rowCount) throw fail(409, 'IDEMPOTENCY_KEY_REUSED');

  // 3. State gates, all evaluated on the database clock.
  if (!acceptsDraws(c)) throw fail(409, 'CAMPAIGN_NOT_ACTIVE');
  if (!c.current_terms_version || !(await customerAcceptedVersion(tx, c.id, input.customerId, c.current_terms_version))) throw fail(403, 'TERMS_REQUIRED');

  // 4. Eligibility lock; the intent must be THE intent of the next unused chance.
  const er = await tx.query<{ total_chances: number; used_chances: number; status: string }>(
    `SELECT total_chances, used_chances, status FROM eligibilities WHERE campaign_id = $1 AND customer_id = $2 FOR UPDATE`, [c.id, input.customerId]);
  const elig = er.rows[0];
  if (!elig || elig.status !== 'ELIGIBLE') throw fail(403, 'FORBIDDEN');
  const ir = await tx.query<{ chance_no: number }>(
    `SELECT chance_no FROM draw_intents WHERE id = $1 AND campaign_id = $2 AND customer_id = $3`, [input.intentId, c.id, input.customerId]);
  const intent = ir.rows[0];
  if (!intent) throw fail(409, 'INTENT_STALE');
  if (elig.used_chances >= elig.total_chances) throw fail(409, 'NO_CHANCES');
  if (intent.chance_no !== elig.used_chances + 1) throw fail(409, 'INTENT_STALE');

  // 5. Pool, locked. Every configured reward is read (also the ones that cannot be drawn right now) because under
  //    TO_NO_REWARD their weight moves to "no reward". Release window and daily cap are judged on the database clock.
  const cfg = parseConfig(c.config);
  const all = await tx.query<{ id: string; name: string; display_value: string; conditions: string; image_path: string | null; tier: string | null; weight: number; stock_remaining: number; version: number; in_window: boolean; daily_cap: number | null }>(
    `SELECT id, name, display_value, conditions, image_path, tier, weight, stock_remaining, version, daily_cap,
            ((available_from IS NULL OR available_from <= now()) AND (available_until IS NULL OR now() < available_until)) AS in_window
     FROM rewards WHERE campaign_id = $1 AND active AND NOT locked AND weight > 0 ORDER BY id FOR UPDATE`, [c.id]);
  if (c.reward_mode !== 'GUARANTEED' && c.reward_mode !== 'ALLOW_NO_REWARD') throw fail(409, 'CAMPAIGN_NOT_ACTIVE');
  const issuedToday = new Map<string, number>();
  if (all.rows.some((r) => r.daily_cap !== null)) {
    // "Today" is the campaign's calendar day. The campaign lock above makes this count stable for the whole draw.
    const t = await tx.query<{ reward_id: string; n: number }>(
      `SELECT reward_id, count(*)::int AS n FROM draws
       WHERE campaign_id = $1 AND reward_id IS NOT NULL AND created_at >= (date_trunc('day', now() AT TIME ZONE $2) AT TIME ZONE $2) GROUP BY reward_id`, [c.id, cfg.timezone ?? 'Asia/Bangkok']);
    for (const x of t.rows) issuedToday.set(x.reward_id, x.n);
  }
  const state = all.rows.map((r) => ({ ...r, available: r.in_window && (r.daily_cap === null || (issuedToday.get(r.id) ?? 0) < r.daily_cap) }));
  const noRewardWeight = c.reward_mode === 'ALLOW_NO_REWARD' ? c.no_reward_weight : null;
  const redistribution = c.redistribution === 'TO_NO_REWARD' ? 'TO_NO_REWARD' : 'RENORMALIZE';
  const entries = buildPool(state.map((r) => ({ id: r.id, weight: r.weight, stockRemaining: r.stock_remaining, locked: false, active: true, available: r.available })), noRewardWeight, redistribution);
  if (entries.length === 0) throw fail(503, 'POOL_UNAVAILABLE'); // rollback → no chance consumed (T09)
  const rr = { rows: state.filter((r) => r.stock_remaining > 0 && r.available) };

  // 6. Cryptographic weighted draw. Never Math.random; nothing from the client influences the outcome.
  const total = totalWeight(entries);
  const roll = hooks.rng ? hooks.rng(total) : crypto.randomInt(total);
  const picked = pickByRoll(entries, roll);
  const reward = picked.rewardId ? rr.rows.find((r) => r.id === picked.rewardId)! : null;

  // 7. Conditional mutations — each must affect exactly one row or the whole transaction aborts.
  if (reward) {
    const s = await tx.query(`UPDATE rewards SET stock_remaining = stock_remaining - 1 WHERE id = $1 AND campaign_id = $2 AND stock_remaining > 0`, [reward.id, c.id]);
    if (s.rowCount !== 1) throw new Error('stock decrement invariant violated');
  }
  const u = await tx.query(
    `UPDATE eligibilities SET used_chances = used_chances + 1, version = version + 1
     WHERE campaign_id = $1 AND customer_id = $2 AND used_chances < total_chances AND used_chances = $3`, [c.id, input.customerId, intent.chance_no - 1]);
  if (u.rowCount !== 1) throw new Error('chance increment invariant violated');

  const drawId = newId();
  const reference = newReference(cfg.referencePrefix ?? 'RW');
  const rewardSnapshot = reward
    ? { rewardId: reward.id, rewardVersion: reward.version, name: reward.name, displayValue: reward.display_value, conditions: reward.conditions, imagePath: reward.image_path, tier: reward.tier, termsVersion: c.current_terms_version }
    : { termsVersion: c.current_terms_version };
  const poolSnapshot = {
    configVersion: c.config_version, rewardMode: c.reward_mode, redistribution: c.redistribution, noRewardWeight, totalWeight: total,
    noRewardWeightEffective: entries.find((e) => e.rewardId === null)?.weight ?? null,
    entries: rr.rows.map((r) => ({ rewardId: r.id, rewardVersion: r.version, weight: r.weight, stockBefore: r.stock_remaining })),
    heldBack: state.filter((r) => !(r.stock_remaining > 0 && r.available)).map((r) => ({ rewardId: r.id, weight: r.weight, reason: r.stock_remaining <= 0 ? 'OUT_OF_STOCK' : r.in_window ? 'DAILY_CAP' : 'OUTSIDE_WINDOW' })),
  };
  await tx.query(
    `INSERT INTO draws(id, reference_id, campaign_id, customer_id, chance_no, intent_id, idempotency_key, reward_id, outcome, claim_status, config_version, reward_snapshot, pool_snapshot, gift_no)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [drawId, reference, c.id, input.customerId, intent.chance_no, input.intentId, input.idempotencyKey, reward?.id ?? null,
      reward ? 'COUPON' : 'NO_REWARD', reward ? 'PENDING' : 'NOT_APPLICABLE', c.config_version, JSON.stringify(rewardSnapshot), JSON.stringify(poolSnapshot), input.giftNo]);
  await writeAudit(tx, {
    campaignId: c.id, adminId: null, action: 'DRAW_COMMITTED', entityType: 'draw', entityId: reference,
    changes: { chanceNo: intent.chance_no, outcome: reward ? 'COUPON' : 'NO_REWARD', rewardId: reward?.id ?? null, configVersion: c.config_version },
  });

  // Queued in the same transaction as the draw: a committed draw is always queued, a rolled-back one never is.
  if (cfg.sheetSync === true) await tx.query(`INSERT INTO sheet_outbox(draw_id, campaign_id) VALUES ($1,$2)`, [drawId, c.id]);

  await hooks.beforeCommit?.();

  const d = await tx.query<DrawRow>(`${DRAW_SELECT} WHERE d.id = $1`, [drawId]);
  return { draw: toSealedDraw(d.rows[0]!), remaining: elig.total_chances - elig.used_chances - 1, replayed: false };
}

/**
 * Owner state + stable intent issuance. Exactly one intent exists per (campaign, customer, chance_no);
 * every tab/refresh receives the same pending intent. A new intent is issued only after the previous
 * result was acknowledged, and never outside the active window.
 */
export async function meState(campaignId: string, customerId: string): Promise<MeState> {
  return withTx(async (tx) => {
    const c = await campaignById(tx, campaignId);
    if (!c) throw fail(404, 'NOT_FOUND');
    const er = await tx.query<{ total_chances: number; used_chances: number; status: string }>(
      `SELECT total_chances, used_chances, status FROM eligibilities WHERE campaign_id = $1 AND customer_id = $2 FOR UPDATE`, [campaignId, customerId]);
    const e = er.rows[0];
    if (!e || e.status !== 'ELIGIBLE') throw fail(401, 'SESSION_EXPIRED');
    const remaining = Math.max(0, e.total_chances - e.used_chances);
    const base = { remaining, total: e.total_chances, intentId: null, pendingReference: null, hasHistory: e.used_chances > 0 };

    const pending = await tx.query<{ reference_id: string; revealed_at: Date | null }>(
      `SELECT d.reference_id, i.revealed_at FROM draws d JOIN draw_intents i ON i.id = d.intent_id
       WHERE d.campaign_id = $1 AND d.customer_id = $2 AND i.acknowledged_at IS NULL ORDER BY (i.revealed_at IS NULL) DESC, d.chance_no DESC LIMIT 1`, [campaignId, customerId]);
    // A sealed coupon is recovered before anything else; then a revealed result that never reached the screen.
    if (pending.rows[0]) return { ...base, status: pending.rows[0].revealed_at === null ? 'REVEAL_PENDING' : 'RESULT_PENDING', pendingReference: pending.rows[0].reference_id };
    if (remaining === 0) return { ...base, status: 'NO_CHANCES' };
    if (!acceptsDraws(c)) return { ...base, status: 'CAMPAIGN_NOT_ACTIVE' };
    if (!c.current_terms_version || !(await customerAcceptedVersion(tx, campaignId, customerId, c.current_terms_version))) return { ...base, status: 'TERMS_REQUIRED' };

    const chanceNo = e.used_chances + 1;
    await tx.query(
      `INSERT INTO draw_intents(id, campaign_id, customer_id, chance_no) VALUES ($1,$2,$3,$4) ON CONFLICT (campaign_id, customer_id, chance_no) DO NOTHING`,
      [newId(), campaignId, customerId, chanceNo]);
    const ir = await tx.query<{ id: string }>(`SELECT id FROM draw_intents WHERE campaign_id = $1 AND customer_id = $2 AND chance_no = $3`, [campaignId, customerId, chanceNo]);
    return { ...base, status: 'CAN_DRAW', intentId: ir.rows[0]!.id };
  });
}

/** Revealed results in full; committed-but-sealed draws only as opaque handles (no outcome, no reward). */
export async function ownResults(db: Db, campaignId: string, customerId: string): Promise<{ results: ResultView[]; sealed: SealedDraw[] }> {
  const r = await db.query<DrawRow>(`${DRAW_SELECT} WHERE d.campaign_id = $1 AND d.customer_id = $2 ORDER BY d.chance_no DESC`, [campaignId, customerId]);
  return { results: r.rows.filter((d) => d.revealed_at !== null).map(toResultView), sealed: r.rows.filter((d) => d.revealed_at === null).map(toSealedDraw) };
}

export async function ownResult(db: Db, campaignId: string, customerId: string, reference: string): Promise<ResultView | null> {
  const r = await db.query<DrawRow>(`${DRAW_SELECT} WHERE d.campaign_id = $1 AND d.customer_id = $2 AND d.reference_id = $3`, [campaignId, customerId, reference]);
  // A sealed draw is not readable through the result endpoint: the only way to its content is the reveal operation.
  return r.rows[0] && r.rows[0].revealed_at !== null ? toResultView(r.rows[0]) : null;
}

/**
 * The owner tapped the mystery coupon. Idempotent: the first call stamps revealed_at, every later call returns the
 * same committed result. It reads the draw that performDraw already committed — no RNG, no chance, no stock here.
 */
export async function revealResult(db: Db, campaignId: string, customerId: string, reference: string): Promise<ResultView | null> {
  const found = await db.query<{ intent_id: string }>(`SELECT intent_id FROM draws WHERE campaign_id = $1 AND customer_id = $2 AND reference_id = $3`, [campaignId, customerId, reference]);
  const row = found.rows[0];
  if (!row) return null;
  await db.query(`UPDATE draw_intents SET revealed_at = now() WHERE id = $1 AND revealed_at IS NULL`, [row.intent_id]);
  const r = await db.query<DrawRow>(`${DRAW_SELECT} WHERE d.campaign_id = $1 AND d.customer_id = $2 AND d.reference_id = $3`, [campaignId, customerId, reference]);
  return r.rows[0] ? toResultView(r.rows[0]) : null;
}

/** Idempotent acknowledgement that the owner has seen the result; unlocks issuing the next intent. A sealed coupon cannot be acknowledged. */
export async function acknowledgeResult(db: Db, campaignId: string, customerId: string, reference: string): Promise<boolean | 'SEALED'> {
  const r = await db.query<{ intent_id: string }>(`SELECT intent_id FROM draws WHERE campaign_id = $1 AND customer_id = $2 AND reference_id = $3`, [campaignId, customerId, reference]);
  const row = r.rows[0];
  if (!row) return false;
  const u = await db.query<{ revealed_at: Date | null }>(`SELECT revealed_at FROM draw_intents WHERE id = $1`, [row.intent_id]);
  if (!u.rows[0] || u.rows[0].revealed_at === null) return 'SEALED';
  await db.query(`UPDATE draw_intents SET acknowledged_at = now() WHERE id = $1 AND acknowledged_at IS NULL AND revealed_at IS NOT NULL`, [row.intent_id]);
  return true;
}
