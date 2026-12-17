// Pure weighted-pool logic. No I/O, no randomness source of its own: the caller injects the RNG
// (crypto.randomInt in production) so the maths is unit-testable.
export interface PoolReward { id: string; weight: number; stockRemaining: number; locked: boolean; active: boolean }
export interface PoolEntry { rewardId: string | null; weight: number }

/** A reward takes part only when active, unlocked, weight > 0 and stock > 0. Visibility is irrelevant. */
export const isEligibleReward = (r: PoolReward): boolean =>
  r.active && !r.locked && Number.isInteger(r.weight) && r.weight > 0 && r.stockRemaining > 0;

export function buildPool(rewards: PoolReward[], noRewardWeight: number | null): PoolEntry[] {
  const coupons = rewards.filter(isEligibleReward).map((r) => ({ rewardId: r.id as string | null, weight: r.weight }));
  // No distributable coupon → empty pool → the draw stops without consuming a chance (brief p.11).
  if (coupons.length === 0) return [];
  if (noRewardWeight !== null) {
    if (!Number.isInteger(noRewardWeight) || noRewardWeight <= 0) throw new Error('invalid no-reward weight');
    coupons.push({ rewardId: null, weight: noRewardWeight });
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

/** Effective odds (renormalised over eligible rewards) for admin display. Percentages, 2 decimals. */
export function effectiveOdds(rewards: PoolReward[], noRewardWeight: number | null): { byReward: Record<string, number>; noReward: number } {
  const entries = buildPool(rewards, noRewardWeight);
  const byReward: Record<string, number> = Object.fromEntries(rewards.map((r) => [r.id, 0]));
  if (entries.length === 0) return { byReward, noReward: 0 };
  const total = totalWeight(entries);
  let noReward = 0;
  for (const e of entries) {
    const pct = Math.round((e.weight / total) * 10000) / 100;
    if (e.rewardId === null) noReward = pct; else byReward[e.rewardId] = pct;
  }
  return { byReward, noReward };
}
