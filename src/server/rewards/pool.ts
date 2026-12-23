// Pure weighted-pool logic. No I/O, no randomness source of its own: the caller injects the RNG
// (crypto.randomInt in production) so the maths is unit-testable.
export interface PoolReward {
  id: string; weight: number; stockRemaining: number; locked: boolean; active: boolean;
  /** false when the prize is outside its release window or has reached today's cap. Absent = no such limit. */
  available?: boolean;
}
export type Redistribution = 'RENORMALIZE' | 'TO_NO_REWARD';
export interface PoolEntry { rewardId: string | null; weight: number }

/** Configured to take part at all: active, unlocked and weight > 0. */
export const isConfiguredReward = (r: PoolReward): boolean => r.active && !r.locked && Number.isInteger(r.weight) && r.weight > 0;
/** A reward can be drawn right now only when configured, in stock and not held back by its window / daily cap. Visibility is irrelevant. */
export const isEligibleReward = (r: PoolReward): boolean => isConfiguredReward(r) && r.stockRemaining > 0 && r.available !== false;

/**
 * RENORMALIZE (default): rewards that cannot be drawn simply leave the pool, the rest keep their relative weights.
 * TO_NO_REWARD: the weight of every configured reward that cannot be drawn right now is added to "no reward",
 * so each prize keeps its absolute configured rate. Needs a no-reward weight.
 */
export function buildPool(rewards: PoolReward[], noRewardWeight: number | null, redistribution: Redistribution = 'RENORMALIZE'): PoolEntry[] {
  const coupons = rewards.filter(isEligibleReward).map((r) => ({ rewardId: r.id as string | null, weight: r.weight }));
  if (redistribution === 'TO_NO_REWARD' && noRewardWeight === null) throw new Error('TO_NO_REWARD needs a no-reward weight');
  // No distributable coupon:
  //  * RENORMALIZE → empty pool → the draw stops without consuming a chance (brief p.11).
  //  * TO_NO_REWARD → the campaign keeps running and the draw is "no prize" (marketing decision 22 Dec 2026: prizes
  //    are spread to the last day, and a draw between two releases or after the last prize is a normal no-prize draw).
  //    A campaign with no configured prize at all still has an empty pool: that is a set-up error, not a result.
  if (coupons.length === 0 && !(redistribution === 'TO_NO_REWARD' && rewards.some(isConfiguredReward))) return [];
  if (noRewardWeight !== null) {
    if (!Number.isInteger(noRewardWeight) || noRewardWeight <= 0) throw new Error('invalid no-reward weight');
    const heldBack = redistribution === 'TO_NO_REWARD' ? rewards.filter((r) => isConfiguredReward(r) && !isEligibleReward(r)).reduce((n, r) => n + r.weight, 0) : 0;
    coupons.push({ rewardId: null, weight: noRewardWeight + heldBack });
  }
  return coupons;
}

export function totalWeight(entries: PoolEntry[]): number {
  let total = 0;
  for (const e of entries) {
    if (!Number.isInteger(e.weight) || e.weight <= 0) throw new Error('invalid weight in pool');
    total += e.weight;
  }
  // crypto.randomInt supports ranges below 2^48.
  if (total <= 0 || total >= 2 ** 48) throw new Error('pool weight out of range');
  return total;
}

/** roll must be a uniform integer in [0, totalWeight). */
export function pickByRoll(entries: PoolEntry[], roll: number): PoolEntry {
  const total = totalWeight(entries);
  if (!Number.isInteger(roll) || roll < 0 || roll >= total) throw new Error('roll out of range');
  let acc = 0;
  for (const e of entries) {
    acc += e.weight;
    if (roll < acc) return e;
  }
  throw new Error('unreachable');
}

/** Effective odds right now for admin display. Percentages, 4 decimals (rates such as 1 in 7,000 must stay visible). */
export function effectiveOdds(rewards: PoolReward[], noRewardWeight: number | null, redistribution: Redistribution = 'RENORMALIZE'): { byReward: Record<string, number>; noReward: number } {
  const entries = buildPool(rewards, noRewardWeight, redistribution);
  const byReward: Record<string, number> = Object.fromEntries(rewards.map((r) => [r.id, 0]));
  if (entries.length === 0) return { byReward, noReward: 0 };
  const total = totalWeight(entries);
  let noReward = 0;
  for (const e of entries) {
    const pct = Math.round((e.weight / total) * 1000000) / 10000;
    if (e.rewardId === null) noReward = pct; else byReward[e.rewardId] = pct;
  }
  return { byReward, noReward };
}
