import { describe, expect, it } from 'vitest';
import { pool } from '@/server/db/pool';
import { acknowledgeResult, meState, ownResult, ownResults, performDraw, revealResult } from '@/server/rewards/draw';
import { drawSealed, errCode, idemKey, makeCampaign, makeCustomer, signIn, snapshot } from '../helpers/db';

// V4 seven-step journey: a committed draw is sealed until its owner taps the mystery coupon.
describe('mystery coupon reveal (V4)', () => {
  it('V4-01 the draw answer and every owner read stay sealed until reveal: no outcome, no reward', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 5 }] });
    const cust = await makeCustomer(c, 2);
    await signIn(c, cust);
    const out = await drawSealed(c, cust);
    expect(Object.keys(out.draw).sort()).toEqual(['chanceNo', 'createdAt', 'giftNo', 'reference', 'revealed']);
    expect(out.draw.revealed).toBe(false);
    expect(JSON.stringify(out)).not.toMatch(/outcome|reward|displayValue|COUPON|NO_REWARD/);
    const bundle = await ownResults(pool(), c.id, cust.id);
    expect(bundle.results).toEqual([]);
    expect(bundle.sealed.map((s) => s.reference)).toEqual([out.draw.reference]);
    expect(JSON.stringify(bundle)).not.toMatch(/outcome|displayValue|COUPON|NO_REWARD/);
    expect(await ownResult(pool(), c.id, cust.id, out.draw.reference)).toBeNull();
    const me = await meState(c.id, cust.id);
    expect(me.status).toBe('REVEAL_PENDING');
    expect(me.pendingReference).toBe(out.draw.reference);
    expect(me.intentId).toBeNull(); // no next intent while a coupon is sealed
  });

  it('V4-02 reveal is idempotent and returns the reward the draw committed; it never touches chances, stock or draws', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 5 }, { weight: 1, stock: 5 }] });
    const cust = await makeCustomer(c, 3);
    await signIn(c, cust);
    const out = await drawSealed(c, cust);
    const before = await snapshot(c);
    const committed = (await pool().query(`SELECT outcome, reward_snapshot FROM draws WHERE reference_id = $1`, [out.draw.reference])).rows[0];
    const taps = await Promise.all(Array.from({ length: 8 }, () => revealResult(pool(), c.id, cust.id, out.draw.reference)));
    for (const t of taps) expect(t).toEqual(taps[0]);
    expect(taps[0]!.reference).toBe(out.draw.reference);
    expect(taps[0]!.outcome).toBe(committed.outcome);
    expect(taps[0]!.reward?.name).toBe(committed.reward_snapshot.name);
    expect(await snapshot(c)).toEqual(before);
    const stamp = async () => (await pool().query(`SELECT i.revealed_at FROM draw_intents i JOIN draws d ON d.intent_id = i.id WHERE d.reference_id = $1`, [out.draw.reference])).rows[0].revealed_at as Date;
    const first = await stamp();
    await revealResult(pool(), c.id, cust.id, out.draw.reference);
    expect((await stamp()).getTime()).toBe(first.getTime()); // the first tap is the one recorded
    expect((await meState(c.id, cust.id)).status).toBe('RESULT_PENDING');
    expect((await ownResult(pool(), c.id, cust.id, out.draw.reference))?.reference).toBe(out.draw.reference);
  });

  it('V4-03 a sealed coupon cannot be acknowledged or skipped: the next chance opens only after reveal + acknowledgement', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 5 }] });
    const cust = await makeCustomer(c, 2);
    await signIn(c, cust);
    const out = await drawSealed(c, cust);
    expect(await acknowledgeResult(pool(), c.id, cust.id, out.draw.reference)).toBe('SEALED');
    expect((await meState(c.id, cust.id)).status).toBe('REVEAL_PENDING');
    // replaying the draw (refresh, retry, second tab) returns the same sealed handle and allocates nothing
    const replay = await performDraw({ campaignId: c.id, customerId: cust.id, intentId: out.intentId, idempotencyKey: out.key, giftNo: 4 });
    expect(replay.replayed).toBe(true);
    expect(replay.draw).toEqual(out.draw);
    expect(await snapshot(c)).toMatchObject({ draws: 1, used: 1, issued: 1 });
    await revealResult(pool(), c.id, cust.id, out.draw.reference);
    expect(await acknowledgeResult(pool(), c.id, cust.id, out.draw.reference)).toBe(true);
    const next = await meState(c.id, cust.id);
    expect(next.status).toBe('CAN_DRAW');
    expect(next.intentId).not.toBe(out.intentId);
    expect((await performDraw({ campaignId: c.id, customerId: cust.id, intentId: out.intentId, idempotencyKey: idemKey(), giftNo: 1 })).draw.revealed).toBe(true);
    expect(await snapshot(c)).toMatchObject({ draws: 1, used: 1, issued: 1 });
  });

  it('V4-04 reveal is owner- and campaign-scoped: another customer, another campaign or a made-up reference reveal nothing', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 5 }] });
    const other = await makeCampaign();
    const a = await makeCustomer(c, 1);
    const b = await makeCustomer(c, 1);
    await signIn(c, a); await signIn(c, b);
    const out = await drawSealed(c, a);
    expect(await revealResult(pool(), c.id, b.id, out.draw.reference)).toBeNull();
    expect(await revealResult(pool(), other.id, a.id, out.draw.reference)).toBeNull();
    expect(await revealResult(pool(), c.id, a.id, 'MOCK-0000-0000-0000')).toBeNull();
    expect((await meState(c.id, a.id)).status).toBe('REVEAL_PENDING'); // still sealed for its owner
    expect((await ownResults(pool(), c.id, b.id))).toEqual({ results: [], sealed: [] });
  });

  it('V4-05 the reveal still works after the campaign ended: a committed draw is never lost', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 5 }] });
    const cust = await makeCustomer(c, 1);
    await signIn(c, cust);
    const out = await drawSealed(c, cust);
    await pool().query(`UPDATE campaigns SET status = 'ENDED' WHERE id = $1`, [c.id]);
    expect((await meState(c.id, cust.id)).status).toBe('REVEAL_PENDING');
    expect((await revealResult(pool(), c.id, cust.id, out.draw.reference))?.reference).toBe(out.draw.reference);
    expect(await errCode(drawSealed(c, cust))).toBeTruthy(); // and no new draw is possible
  });
});
