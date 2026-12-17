import { afterAll, describe, expect, it } from 'vitest';
import { closePool, pool } from '@/server/db/pool';
import { acknowledgeResult, meState, ownResult, performDraw, revealResult } from '@/server/rewards/draw';
import { updateReward } from '@/server/rewards/admin';
import { drawOnce, errCode, idemKey, makeAdmin, makeCampaign, makeCustomer, signIn, snapshot, uuid } from '../helpers/db';

afterAll(closePool);

const draw = (c: { id: string }, customerId: string, intentId: string, key = idemKey()) =>
  performDraw({ campaignId: c.id, customerId, intentId, idempotencyKey: key, giftNo: 3 });

describe('eligible pool', () => {
  it('T08 locked, inactive, zero-weight and zero-stock rewards never come out (200 draws)', async () => {
    const c = await makeCampaign({ rewards: [
      { name: 'OK', weight: 1, stock: 1000 },
      { name: 'LOCKED', weight: 1000, stock: 1000, locked: true },
      { name: 'INACTIVE', weight: 1000, stock: 1000, active: false },
      { name: 'NOSTOCK', weight: 1000, stock: 0 },
      { name: 'ZEROWEIGHT', weight: 0, stock: 1000 },
      { name: 'HIDDEN-BUT-ELIGIBLE', weight: 1, stock: 1000, visible: false },
    ] });
    const cust = await makeCustomer(c, 200);
    await signIn(c, cust);
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const d = await drawOnce(c, cust);
      seen.add(d.result.reward!.name);
      await acknowledgeResult(pool(), c.id, cust.id, d.result.reference);
    }
    expect([...seen].sort()).toEqual(['HIDDEN-BUT-ELIGIBLE', 'OK']); // visibility does not affect eligibility
    const snap = await snapshot(c);
    expect(snap.draws).toBe(200);
    expect(snap.issued).toBe(200);
    expect(snap.used).toBe(200);
  });

  it('T09 when every reward is unavailable the draw stops and no chance is consumed', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 5, stock: 0 }, { weight: 5, stock: 10, locked: true }, { weight: 5, stock: 10, active: false }] });
    const cust = await makeCustomer(c, 1);
    await signIn(c, cust);
    const me = await meState(c.id, cust.id);
    const e = await draw(c, cust.id, me.intentId!).catch((x) => x);
    expect(e.code).toBe('POOL_UNAVAILABLE');
    expect(e.status).toBe(503);
    const snap = await snapshot(c);
    expect(snap).toMatchObject({ draws: 0, used: 0, issued: 0, drawAudits: 0 });
    // the same intent works once stock is back
    await pool().query(`UPDATE rewards SET stock_total = 1, stock_remaining = 1 WHERE id = $1`, [c.rewardIds[0]]);
    const ok = await draw(c, cust.id, me.intentId!);
    expect((await revealResult(pool(), c.id, cust.id, ok.draw.reference))!.outcome).toBe('COUPON');
  });

  it('T09b no-reward mode with no distributable coupon also stops without deduction', async () => {
    const c = await makeCampaign({ rewardMode: 'ALLOW_NO_REWARD', noRewardWeight: 10, rewards: [{ weight: 5, stock: 0 }] });
    const cust = await makeCustomer(c, 1);
    await signIn(c, cust);
    expect(await errCode(drawOnce(c, cust))).toBe('POOL_UNAVAILABLE');
    expect((await snapshot(c)).used).toBe(0);
  });
});

describe('concurrency and idempotency (real PostgreSQL)', () => {
  it('T10 thirty customers race for the last unit: exactly one wins, stock never negative, losers keep their chance', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 1 }] });
    const custs = await Promise.all(Array.from({ length: 30 }, () => makeCustomer(c, 1)));
    for (const cu of custs) await signIn(c, cu);
    const intents = await Promise.all(custs.map((cu) => meState(c.id, cu.id)));
    const results = await Promise.allSettled(custs.map((cu, i) => draw(c, cu.id, intents[i]!.intentId!)));
    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(29);
    expect(lost.every((r) => r.reason.code === 'POOL_UNAVAILABLE')).toBe(true);
    const snap = await snapshot(c);
    expect(snap.stock[c.rewardIds[0]!]).toBe(0);
    expect(snap).toMatchObject({ draws: 1, used: 1, issued: 1, drawAudits: 1 });
    const neg = await pool().query(`SELECT 1 FROM rewards WHERE campaign_id = $1 AND stock_remaining < 0`, [c.id]);
    expect(neg.rowCount).toBe(0);
  });

  it('T10b 60 concurrent draws over 25 units: issued == draws == used == 25, per-reward stock exact', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 3, stock: 10 }, { weight: 1, stock: 15 }] });
    const custs = await Promise.all(Array.from({ length: 60 }, () => makeCustomer(c, 1)));
    for (const cu of custs) await signIn(c, cu);
    const intents = await Promise.all(custs.map((cu) => meState(c.id, cu.id)));
    const results = await Promise.allSettled(custs.map((cu, i) => draw(c, cu.id, intents[i]!.intentId!)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(25);
    const snap = await snapshot(c);
    expect(snap).toMatchObject({ draws: 25, used: 25, issued: 25, drawAudits: 25 });
    expect(Object.values(snap.stock)).toEqual([0, 0]);
    const perReward = await pool().query(`SELECT reward_id, count(*)::int AS n FROM draws WHERE campaign_id = $1 GROUP BY reward_id`, [c.id]);
    const byId = Object.fromEntries(perReward.rows.map((r) => [r.reward_id, r.n]));
    expect(byId[c.rewardIds[0]!]).toBe(10);
    expect(byId[c.rewardIds[1]!]).toBe(15);
  });

  it('T11 double tap (same intent, same key, 12 parallel requests): one draw, one decrement, one chance', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 50 }] });
    const cust = await makeCustomer(c, 3);
    await signIn(c, cust);
    const me = await meState(c.id, cust.id);
    const key = idemKey();
    const out = await Promise.all(Array.from({ length: 12 }, () => draw(c, cust.id, me.intentId!, key)));
    expect(new Set(out.map((o) => o.draw.reference)).size).toBe(1);
    expect(out.filter((o) => !o.replayed)).toHaveLength(1);
    const snap = await snapshot(c);
    expect(snap).toMatchObject({ draws: 1, used: 1, issued: 1 });
    expect(snap.stock[c.rewardIds[0]!]).toBe(49);
  });

  it('T12 two tabs get the same pending intent; different idempotency keys commit one identical outcome', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 50 }, { weight: 1, stock: 50 }] });
    const cust = await makeCustomer(c, 2);
    await signIn(c, cust);
    const [tabA, tabB] = await Promise.all([meState(c.id, cust.id), meState(c.id, cust.id)]);
    expect(tabA.intentId).toBe(tabB.intentId);
    const [a, b] = await Promise.all([draw(c, cust.id, tabA.intentId!, idemKey()), draw(c, cust.id, tabB.intentId!, idemKey())]);
    expect(a.draw.reference).toBe(b.draw.reference);
    expect((await revealResult(pool(), c.id, cust.id, a.draw.reference))!).toEqual((await revealResult(pool(), c.id, cust.id, b.draw.reference))!);
    expect((await snapshot(c))).toMatchObject({ draws: 1, used: 1, issued: 1 });
  });

  it('T13 retry after a lost response returns the same result and reference', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 5 }, { weight: 1, stock: 5 }] });
    const cust = await makeCustomer(c, 1);
    await signIn(c, cust);
    const first = await drawOnce(c, cust); // imagine this response never reached the browser
    const retry = await draw(c, cust.id, first.intentId, first.key);
    expect(retry.replayed).toBe(true);
    expect(retry.draw.reference).toBe(first.result.reference);
    expect(retry).not.toHaveProperty('result'); // the draw call never carries the reward
    const me = await meState(c.id, cust.id); // recovery path via GET /me
    expect(me.status).toBe('RESULT_PENDING');
    expect(me.pendingReference).toBe(first.result.reference);
    expect((await snapshot(c))).toMatchObject({ draws: 1, used: 1, issued: 1 });
  });

  it('T13b an idempotency key cannot be reused for a different intent', async () => {
    const c = await makeCampaign();
    const cust = await makeCustomer(c, 2);
    await signIn(c, cust);
    const first = await drawOnce(c, cust);
    await acknowledgeResult(pool(), c.id, cust.id, first.result.reference);
    const next = await meState(c.id, cust.id);
    expect(await errCode(draw(c, cust.id, next.intentId!, first.key))).toBe('IDEMPOTENCY_KEY_REUSED');
    expect((await snapshot(c)).draws).toBe(1);
  });

  it('T14 an exception injected just before COMMIT rolls back stock, chance, draw and audit', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 7 }] });
    const cust = await makeCustomer(c, 1);
    await signIn(c, cust);
    const before = await snapshot(c);
    const me = await meState(c.id, cust.id);
    const key = idemKey();
    await expect(performDraw({ campaignId: c.id, customerId: cust.id, intentId: me.intentId!, idempotencyKey: key, giftNo: 1 },
      { beforeCommit: () => { throw new Error('injected failure before commit'); } })).rejects.toThrow('injected failure');
    expect(await snapshot(c)).toEqual(before);
    // the same intent + key then succeeds exactly once
    const ok = await draw(c, cust.id, me.intentId!, key);
    expect(ok.replayed).toBe(false);
    expect(await snapshot(c)).toMatchObject({ draws: 1, used: 1, issued: 1, drawAudits: 1 });
  });

  it('T15 replaying a stale (already committed) intent while another chance exists returns the old draw only', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 10 }] });
    const cust = await makeCustomer(c, 3);
    await signIn(c, cust);
    const first = await drawOnce(c, cust);
    await acknowledgeResult(pool(), c.id, cust.id, first.result.reference);
    const replays = await Promise.all([draw(c, cust.id, first.intentId, idemKey()), draw(c, cust.id, first.intentId, first.key), draw(c, cust.id, first.intentId, idemKey())]);
    for (const r of replays) { expect(r.replayed).toBe(true); expect(r.draw.reference).toBe(first.result.reference); }
    expect(await snapshot(c)).toMatchObject({ draws: 1, used: 1, issued: 1 });
  });

  it('T15b foreign or fabricated intents allocate nothing', async () => {
    const c = await makeCampaign();
    const a = await makeCustomer(c, 1);
    const b = await makeCustomer(c, 1);
    await signIn(c, a); await signIn(c, b);
    const meA = await meState(c.id, a.id);
    expect(await errCode(draw(c, b.id, meA.intentId!))).toBe('INTENT_STALE'); // B using A's intent
    expect(await errCode(draw(c, b.id, uuid()))).toBe('INTENT_STALE');
    expect((await snapshot(c)).draws).toBe(0);
    const doneA = await draw(c, a.id, meA.intentId!);
    expect(await errCode(draw(c, b.id, meA.intentId!))).toBe('INTENT_STALE'); // committed intent of A is invisible to B
    expect(await ownResult(pool(), c.id, b.id, doneA.draw.reference)).toBeNull();
  });

  it('T16 three chances: a new intent is issued only after explicit acknowledgement; exactly one draw per chance', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 10 }] });
    const cust = await makeCustomer(c, 3);
    await signIn(c, cust);
    const refs: string[] = [];
    for (let chance = 1; chance <= 3; chance++) {
      const d = await drawOnce(c, cust);
      expect(d.result.chanceNo).toBe(chance);
      expect(d.remaining).toBe(3 - chance);
      refs.push(d.result.reference);
      const pending = await meState(c.id, cust.id);
      expect(pending.status).toBe('RESULT_PENDING'); // no auto-draw, no next intent yet
      expect(pending.intentId).toBeNull();
      await acknowledgeResult(pool(), c.id, cust.id, d.result.reference);
      await acknowledgeResult(pool(), c.id, cust.id, d.result.reference); // repeat ACK is idempotent
    }
    const end = await meState(c.id, cust.id);
    expect(end.status).toBe('NO_CHANCES');
    expect(new Set(refs).size).toBe(3);
    const rows = await pool().query(`SELECT chance_no FROM draws WHERE campaign_id = $1 AND customer_id = $2 ORDER BY chance_no`, [c.id, cust.id]);
    expect(rows.rows.map((r) => r.chance_no)).toEqual([1, 2, 3]);
    expect(await snapshot(c)).toMatchObject({ draws: 3, used: 3, issued: 3 });
  });

  it('T16b DB uniqueness backs the service: a second draw row for the same chance is impossible', async () => {
    const c = await makeCampaign();
    const cust = await makeCustomer(c, 2);
    await signIn(c, cust);
    const d = await drawOnce(c, cust);
    const row = (await pool().query(`SELECT * FROM draws WHERE reference_id = $1`, [d.result.reference])).rows[0];
    await expect(pool().query(
      `INSERT INTO draws(id, reference_id, campaign_id, customer_id, chance_no, intent_id, idempotency_key, reward_id, outcome, claim_status, config_version, reward_snapshot, pool_snapshot)
       VALUES ($1,'DUP-REF',$2,$3,$4,$5,'other-key',$6,'COUPON','PENDING',1,'{}','{}')`, [uuid(), row.campaign_id, row.customer_id, row.chance_no, row.intent_id, row.reward_id])).rejects.toMatchObject({ code: '23505' });
    await expect(pool().query(`UPDATE draws SET reward_snapshot = '{"name":"tampered"}' WHERE id = $1`, [row.id])).rejects.toThrow(/immutable/);
    await expect(pool().query(`DELETE FROM draws WHERE id = $1`, [row.id])).rejects.toThrow(/cannot be deleted/);
    await expect(pool().query(`UPDATE eligibilities SET used_chances = total_chances + 1 WHERE campaign_id = $1`, [c.id])).rejects.toMatchObject({ code: '23514' });
    await expect(pool().query(`UPDATE rewards SET stock_remaining = -1 WHERE campaign_id = $1`, [c.id])).rejects.toMatchObject({ code: '23514' });
  });

  it('T17 admin edits racing with draws: every draw snapshot matches exactly one config version, stock stays consistent', async () => {
    const c = await makeCampaign({ rewards: [{ name: 'A', weight: 60, stock: 500 }, { name: 'B', weight: 30, stock: 500 }] });
    const op = await makeAdmin(c, ['OPERATION']);
    const custs = await Promise.all(Array.from({ length: 40 }, () => makeCustomer(c, 1)));
    for (const cu of custs) await signIn(c, cu);
    const intents = await Promise.all(custs.map((cu) => meState(c.id, cu.id)));
    const edits = (async () => {
      for (let i = 0; i < 8; i++) {
        const cur = (await pool().query(`SELECT version FROM rewards WHERE id = $1`, [c.rewardIds[1]])).rows[0].version;
        await updateReward(op, c.rewardIds[1]!, cur, i % 2 === 0 ? { locked: true, weight: 30 + i } : { locked: false, weight: 30 + i }, 'race test', 'req');
      }
    })();
    const [results] = await Promise.all([Promise.allSettled(custs.map((cu, i) => draw(c, cu.id, intents[i]!.intentId!))), edits]);
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    const rows = await pool().query(`SELECT d.config_version, d.reward_id, d.pool_snapshot, d.reward_snapshot FROM draws d WHERE d.campaign_id = $1`, [c.id]);
    expect(rows.rowCount).toBe(40);
    const weightByVersion = new Map<number, string>();
    for (const r of rows.rows) {
      expect(r.pool_snapshot.configVersion).toBe(r.config_version);
      const entries = r.pool_snapshot.entries as { rewardId: string; weight: number }[];
      expect(entries.some((e) => e.rewardId === r.reward_id)).toBe(true); // the awarded reward was eligible in the snapshot used
      const sig = JSON.stringify(entries.map((e) => [e.rewardId, e.weight]));
      if (weightByVersion.has(r.config_version)) expect(weightByVersion.get(r.config_version)).toBe(sig); else weightByVersion.set(r.config_version, sig);
    }
    const snap = await snapshot(c);
    expect(snap).toMatchObject({ draws: 40, used: 40, issued: 40 });
    const cv = await pool().query(`SELECT config_version FROM campaigns WHERE id = $1`, [c.id]);
    expect(cv.rows[0].config_version).toBe(1 + 8);
  });

  it('T18 approved no-reward mode: explicit NO_REWARD outcome consumes the chance but never stock', async () => {
    const c = await makeCampaign({ rewardMode: 'ALLOW_NO_REWARD', noRewardWeight: 70, rewards: [{ weight: 30, stock: 1000 }] });
    const cust = await makeCustomer(c, 2);
    await signIn(c, cust);
    // rng seam: roll 30 lands in the no-reward band [30,100); roll 0 lands on the coupon
    const me = await meState(c.id, cust.id);
    const none = await performDraw({ campaignId: c.id, customerId: cust.id, intentId: me.intentId!, idempotencyKey: idemKey(), giftNo: 2 }, { rng: (total) => { expect(total).toBe(100); return 30; } });
    const noneResult = (await revealResult(pool(), c.id, cust.id, none.draw.reference))!;
    expect(noneResult.outcome).toBe('NO_REWARD');
    expect(noneResult.reward).toBeNull();
    expect(noneResult.claimStatus).toBe('NOT_APPLICABLE');
    let snap = await snapshot(c);
    expect(snap).toMatchObject({ draws: 1, used: 1, issued: 0 });
    await acknowledgeResult(pool(), c.id, cust.id, none.draw.reference);
    const coupon = await drawOnce(c, cust, { rng: () => 0 });
    expect(coupon.result.outcome).toBe('COUPON');
    snap = await snapshot(c);
    expect(snap).toMatchObject({ draws: 2, used: 2, issued: 1 });
  });

  it('distribution sanity: A60/B30/C10 with C locked renormalises to ~2:1 over 600 real draws', async () => {
    const c = await makeCampaign({ rewards: [{ name: 'A', weight: 60, stock: 5000 }, { name: 'B', weight: 30, stock: 5000 }, { name: 'C', weight: 10, stock: 5000, locked: true }] });
    const cust = await makeCustomer(c, 600);
    await signIn(c, cust);
    const counts: Record<string, number> = { A: 0, B: 0, C: 0 };
    for (let i = 0; i < 600; i++) {
      const d = await drawOnce(c, cust);
      counts[d.result.reward!.name]! += 1;
      await acknowledgeResult(pool(), c.id, cust.id, d.result.reference);
    }
    expect(counts.C).toBe(0);
    expect(counts.A! / 600).toBeGreaterThan(0.58); // expected 0.667, ±4.5σ band
    expect(counts.A! / 600).toBeLessThan(0.75);
  });
});
