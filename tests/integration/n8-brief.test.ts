// Marketing brief "N8TH Secret Santa" (20 Dec 2026): release days, daily spread, absolute win rates,
// verification by phone + N8 Nickname, nickname import and the collection-sheet export.
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, pool } from '@/server/db/pool';
import { acceptTerms } from '@/server/eligibility/terms';
import { verifyCustomer } from '@/server/eligibility/verify';
import { commitImport, previewImport } from '@/server/imports/service';
import { exportWinners, SHEET_HEADERS } from '@/server/claims/service';
import { flushSheetOutbox, sheetSyncStatus } from '@/server/sheets/sync';
import { addMember, changeMemberId, customerDetail } from '@/server/admin-customers';
import { listRewards, updateReward } from '@/server/rewards/admin';
import { ownResults } from '@/server/rewards/draw';
import { drawOnce, errCode, makeAdmin, makeCampaign, makeCustomer as rawCustomer, signIn, snapshot, type TestCampaign } from '../helpers/db';

/** A member who has accepted the terms and verified (Brand ID campaigns). */
const makeCustomer = async (c: TestCampaign, chances = 1) => { const cust = await rawCustomer(c, chances); await signIn(c, cust); return cust; };

afterAll(closePool);

const toNoReward = (c: TestCampaign) => pool().query(`UPDATE campaigns SET redistribution = 'TO_NO_REWARD' WHERE id = $1`, [c.id]);
const poolOf = async (reference: string) =>
  (await pool().query<{ pool_snapshot: { totalWeight: number; noRewardWeightEffective: number | null; entries: { rewardId: string }[]; heldBack: { rewardId: string; reason: string }[] } }>(
    `SELECT pool_snapshot FROM draws WHERE reference_id = $1`, [reference])).rows[0]!.pool_snapshot;

describe('release window', () => {
  it('a prize whose release day has not come cannot be drawn, even when the roll lands on it; its weight goes to no-reward', async () => {
    const c = await makeCampaign({ rewardMode: 'ALLOW_NO_REWARD', noRewardWeight: 90, rewards: [{ name: 'GRAND', weight: 5, stock: 1 }, { name: 'SMALL', weight: 5, stock: 100 }] });
    await toNoReward(c);
    await pool().query(`UPDATE rewards SET available_from = now() + interval '2 days' WHERE id = $1`, [c.rewardIds[0]]);
    const cust = await makeCustomer(c, 3);
    // rolls 0..4 belong to SMALL (the only drawable prize); everything else is no-reward, total stays 100
    const a = await drawOnce(c, cust, { rng: (total) => { expect(total).toBe(100); return 99; } });
    expect(a.result.outcome).toBe('NO_REWARD');
    const snap = await poolOf(a.result.reference);
    expect(snap.noRewardWeightEffective).toBe(95);
    expect(snap.entries.map((e) => e.rewardId)).toEqual([c.rewardIds[1]]);
    expect(snap.heldBack).toEqual([{ rewardId: c.rewardIds[0], weight: 5, reason: 'OUTSIDE_WINDOW' }]);
    const stock = (await snapshot(c)).stock;
    expect(stock[c.rewardIds[0]!]).toBe(1);
  });

  it('the prize comes out once its window is open and stops again after the window closes', async () => {
    const c = await makeCampaign({ rewardMode: 'ALLOW_NO_REWARD', noRewardWeight: 90, rewards: [{ name: 'GRAND', weight: 10, stock: 5 }] });
    await toNoReward(c);
    const cust = await makeCustomer(c, 3);
    await pool().query(`UPDATE rewards SET available_from = now() - interval '1 hour', available_until = now() + interval '1 hour' WHERE id = $1`, [c.rewardIds[0]]);
    const won = await drawOnce(c, cust, { rng: () => 0 });
    expect(won.result.reward?.name).toBe('GRAND');
    await pool().query(`UPDATE draw_intents SET acknowledged_at = now() WHERE campaign_id = $1`, [c.id]);
    await pool().query(`UPDATE rewards SET available_until = now() - interval '1 minute' WHERE id = $1`, [c.rewardIds[0]]);
    // 22 Dec review: when no prize can go out the campaign keeps running and the draw is a normal "no prize".
    const after = await drawOnce(c, cust, { rng: (total) => { expect(total).toBe(100); return 0; } });
    expect(after.result.outcome).toBe('NO_REWARD');
    expect((await poolOf(after.result.reference)).heldBack).toEqual([{ rewardId: c.rewardIds[0], weight: 10, reason: 'OUTSIDE_WINDOW' }]);
    expect(await snapshot(c)).toMatchObject({ draws: 2, used: 2, issued: 1 });
  });

  it('all prizes gone: the draw still works and gives "no prize"; a campaign with no prize configured at all stops without using the chance', async () => {
    const c = await makeCampaign({ rewardMode: 'ALLOW_NO_REWARD', noRewardWeight: 90, rewards: [{ name: 'ONLY', weight: 10, stock: 1 }] });
    await toNoReward(c);
    const cust = await makeCustomer(c, 3);
    expect((await drawOnce(c, cust, { rng: () => 0 })).result.reward?.name).toBe('ONLY');
    await pool().query(`UPDATE draw_intents SET acknowledged_at = now() WHERE campaign_id = $1`, [c.id]);
    const empty = await drawOnce(c, cust, { rng: () => 0 });
    expect(empty.result.outcome).toBe('NO_REWARD');
    expect((await poolOf(empty.result.reference)).heldBack).toEqual([{ rewardId: c.rewardIds[0], weight: 10, reason: 'OUT_OF_STOCK' }]);
    expect((await snapshot(c)).stock[c.rewardIds[0]!]).toBe(0); // never below zero
    await pool().query(`UPDATE draw_intents SET acknowledged_at = now() WHERE campaign_id = $1`, [c.id]);
    await pool().query(`UPDATE rewards SET active = false WHERE campaign_id = $1`, [c.id]);
    expect(await errCode(drawOnce(c, cust, { rng: () => 0 }))).toBe('POOL_UNAVAILABLE');
    expect(await snapshot(c)).toMatchObject({ draws: 2, used: 2 });
  });

  it('RENORMALIZE campaigns are unchanged: an unavailable prize just leaves the pool', async () => {
    const c = await makeCampaign({ rewards: [{ name: 'LATER', weight: 1000, stock: 10 }, { name: 'NOW', weight: 1, stock: 10 }] });
    await pool().query(`UPDATE rewards SET available_from = now() + interval '1 day' WHERE id = $1`, [c.rewardIds[0]]);
    const cust = await makeCustomer(c, 1);
    const d = await drawOnce(c, cust, { rng: (total) => { expect(total).toBe(1); return 0; } });
    expect(d.result.reward?.name).toBe('NOW');
  });
});

describe('daily cap', () => {
  it('no more than the cap goes out in one campaign day; later draws that day fall to no-reward and keep the stock', async () => {
    const c = await makeCampaign({ rewardMode: 'ALLOW_NO_REWARD', noRewardWeight: 1, rewards: [{ name: 'DAILY', weight: 99, stock: 50 }, { name: 'OTHER', weight: 1, stock: 50 }] });
    await toNoReward(c);
    await pool().query(`UPDATE rewards SET daily_cap = 2 WHERE id = $1`, [c.rewardIds[0]]);
    // Pool entries are ordered by reward id: DAILY covers rolls 0–98 when it sorts first, otherwise 1–99.
    const roll = c.rewardIds[0]! < c.rewardIds[1]! ? 0 : 1;
    const outcomes: string[] = [];
    for (let i = 0; i < 6; i++) {
      const cust = await makeCustomer(c, 1);
      const d = await drawOnce(c, cust, { rng: () => roll }); // lands on DAILY for as long as DAILY is in the pool
      outcomes.push(d.result.reward?.name ?? 'NONE');
    }
    expect(outcomes.filter((x) => x === 'DAILY')).toHaveLength(2);
    expect(outcomes.slice(0, 2)).toEqual(['DAILY', 'DAILY']);
    const snap = await snapshot(c);
    expect(snap.stock[c.rewardIds[0]!]).toBe(48);
    expect(snap.draws).toBe(6);
    expect(snap.used).toBe(6);
    // Draw rows are immutable, so the day rollover cannot be replayed here; the boundary the cap counts from is checked instead:
    // it must be the most recent midnight in Asia/Bangkok.
    const b = await pool().query<{ since: Date; hour: number; age: number }>(
      `SELECT x.since, extract(hour FROM x.since AT TIME ZONE 'Asia/Bangkok')::int AS hour, extract(epoch FROM now() - x.since)::float AS age
       FROM (SELECT date_trunc('day', now() AT TIME ZONE 'Asia/Bangkok') AT TIME ZONE 'Asia/Bangkok' AS since) x`);
    expect(b.rows[0]!.hour).toBe(0);
    expect(b.rows[0]!.age).toBeGreaterThanOrEqual(0);
    expect(b.rows[0]!.age).toBeLessThan(86_400);
  });

  it('parallel draws never exceed the cap or the stock', async () => {
    const c = await makeCampaign({ rewardMode: 'ALLOW_NO_REWARD', noRewardWeight: 1, rewards: [{ name: 'DAILY', weight: 1000, stock: 3 }, { name: 'FILL', weight: 1, stock: 500 }] });
    await toNoReward(c);
    await pool().query(`UPDATE rewards SET daily_cap = 5 WHERE id = $1`, [c.rewardIds[0]]);
    const custs = await Promise.all(Array.from({ length: 30 }, () => makeCustomer(c, 1)));
    const out = await Promise.all(custs.map((x) => drawOnce(c, x)));
    const daily = out.filter((o) => o.result.reward?.name === 'DAILY').length;
    expect(daily).toBeLessThanOrEqual(3);
    const snap = await snapshot(c);
    expect(snap.draws).toBe(30);
    expect(snap.used).toBe(30);
    expect(snap.stock[c.rewardIds[0]!]).toBe(3 - daily);
    expect(snap.issued).toBe(out.filter((o) => o.result.outcome === 'COUPON').length);
  });

  it('admin can set and clear window and cap; an inverted window is refused; the list shows what is available now', async () => {
    const c = await makeCampaign({ rewardMode: 'ALLOW_NO_REWARD', noRewardWeight: 6510, rewards: [{ weight: 1, stock: 1 }, { weight: 350, stock: 350 }] });
    await toNoReward(c);
    const owner = await makeAdmin(c, ['OWNER']);
    const from = new Date(Date.now() + 86_400_000).toISOString();
    await updateReward(owner, c.rewardIds[0]!, 1, { availableFrom: from, dailyCap: 1 }, 'release day', 'req');
    expect(await errCode(updateReward(owner, c.rewardIds[0]!, 2, { availableUntil: new Date(Date.now() - 1000).toISOString() }, 'bad', 'req'))).toBe('VALIDATION');
    const list = await listRewards(c.id);
    const [grand, small] = list.rewards;
    expect(grand).toMatchObject({ availableFrom: from, dailyCap: 1, availableNow: false, effectivePercent: 0 });
    expect(small!.availableNow).toBe(true);
    expect(small!.effectivePercent).toBeCloseTo((350 / 6861) * 100, 3); // absolute rate: 350 of 1 + 350 + 6510
    expect(list.noRewardPercent).toBeCloseTo((6511 / 6861) * 100, 3);
    await updateReward(owner, c.rewardIds[0]!, 2, { availableFrom: null, dailyCap: null }, 'clear', 'req');
    expect((await listRewards(c.id)).rewards[0]).toMatchObject({ availableFrom: null, dailyCap: null, availableNow: true });
  });
});

describe('verification by phone + N8 Nickname', () => {
  const nickCampaign = () => makeCampaign({ config: { mock: true, defaultChances: 1, verifyBy: 'NICKNAME' } });
  const withNick = async (c: TestCampaign, nickname: string, chances = 1) => {
    const cust = await rawCustomer(c, chances);
    await pool().query(`UPDATE customers SET nickname = $2 WHERE id = $1`, [cust.id, nickname]);
    return cust;
  };
  const verify = async (c: TestCampaign, id: string, mobile: string) => verifyCustomer(c.slug, (await acceptTerms(c.slug, null, 'V1')).newToken, id, mobile, `ip-${Math.random()}`);

  it('matches the exact nickname with the phone of the same record; case matters', async () => {
    const c = await nickCampaign();
    const cust = await withNick(c, 'SantaFan');
    expect((await verify(c, 'SantaFan', cust.mobile)).remaining).toBe(1);
    expect(await errCode(verify(c, 'santafan', cust.mobile))).toBe('INVALID_VERIFICATION');
    expect(await errCode(verify(c, 'SANTAFAN', cust.mobile))).toBe('INVALID_VERIFICATION');
    // the Brand ID is not accepted in a nickname campaign, and unknown / mismatched pairs look exactly the same
    expect(await errCode(verify(c, cust.brandId, cust.mobile))).toBe('INVALID_VERIFICATION');
    expect(await errCode(verify(c, 'SantaFan', '0899999999'))).toBe('INVALID_VERIFICATION');
    expect(await errCode(verify(c, 'nobody', cust.mobile))).toBe('INVALID_VERIFICATION');
  });

  it('two members may share a nickname: each is matched by their own phone only', async () => {
    const c = await nickCampaign();
    const a = await withNick(c, 'Twin');
    const b = await withNick(c, 'Twin');
    await verify(c, 'Twin', a.mobile);
    await verify(c, 'Twin', b.mobile);
    const o = await pool().query<{ customer_id: string }>(`SELECT DISTINCT customer_id FROM sessions WHERE campaign_id = $1 AND customer_id IS NOT NULL`, [c.id]);
    expect(o.rows.map((r) => r.customer_id).sort()).toEqual([a.id, b.id].sort());
  });

  it('one chance per account: after the draw the member is told nothing new can be drawn and still sees the same result', async () => {
    const c = await nickCampaign();
    const cust = await withNick(c, 'OnlyOnce');
    const first = await verify(c, 'OnlyOnce', cust.mobile);
    const d = await drawOnce(c, cust);
    const again = await verify(c, 'OnlyOnce', cust.mobile);
    expect(first).toMatchObject({ remaining: 1, hasHistory: false });
    expect(again).toMatchObject({ remaining: 0, hasHistory: true });
    const bundle = await ownResults(pool(), c.id, cust.id);
    expect(bundle.results.map((r) => r.reference)).toEqual([d.result.reference]);
    expect((await snapshot(c)).draws).toBe(1);
  });

  it('Brand ID campaigns still ignore the nickname', async () => {
    const c = await makeCampaign();
    const cust = await rawCustomer(c);
    await pool().query(`UPDATE customers SET nickname = 'Nick' WHERE id = $1`, [cust.id]);
    expect(await errCode(verify(c, 'Nick', cust.mobile))).toBe('INVALID_VERIFICATION');
    expect((await verify(c, cust.brandId, cust.mobile)).remaining).toBe(1);
  });
});

describe('daily member upload with nickname + collection-sheet export', () => {
  it('imports the nickname column, rejects rows without one, never overwrites a different nickname, and exports the five sheet columns', async () => {
    const c = await makeCampaign({ config: { mock: true, defaultChances: 1, verifyBy: 'NICKNAME', importPolicy: { sameMobileMultipleIds: 'CONFLICT', allowZeroChances: false } } });
    const op = await makeAdmin(c, ['OWNER', 'EXPORTER']);
    const tag = Math.random().toString(36).slice(2, 8).toUpperCase();
    const ph = (n: number) => `0844${String(Math.floor(Math.random() * 90000) + 10000)}${n}`;
    const p1 = ph(1), p2 = ph(2), p3 = ph(3);
    const day1 = Buffer.from(`Brand ID,Phone no.,Nick name N8\nM${tag}1,${p1},AlphaOne\nM${tag}2,${p2},betaTwo\nM${tag}3,${p3},\n`);
    const pre = await previewImport(op, [{ filename: 'day1.csv', data: day1 }], null, 'req');
    if (pre.needsMapping) throw new Error('header suggestion failed');
    expect(pre.mapping).toMatchObject({ brandId: 'Brand ID', mobile: 'Phone no.', nickname: 'Nick name N8' });
    expect(pre.stats).toMatchObject({ NEW: 2, INVALID: 1 });
    await commitImport(op, pre.batchId, pre.previewVersion, 'req');
    const got = await pool().query<{ brand_id: string; nickname: string }>(`SELECT brand_id, nickname FROM customers WHERE brand_id LIKE $1 ORDER BY brand_id`, [`M${tag}%`]);
    expect(got.rows).toEqual([{ brand_id: `M${tag}1`, nickname: 'AlphaOne' }, { brand_id: `M${tag}2`, nickname: 'betaTwo' }]);
    const left = await pool().query(`SELECT 1 FROM import_rows WHERE batch_id = $1 AND status = 'IMPORTED' AND nickname IS NOT NULL`, [pre.batchId]);
    expect(left.rowCount).toBe(0); // staged PII is cleared after commit

    // next day's file: the same members again + one new member + a changed nickname for member 2
    const day2 = Buffer.from(`Brand ID,Phone no.,Nick name N8\nM${tag}1,${p1},AlphaOne\nM${tag}2,${p2},BetaTwo\nM${tag}3,${p3},gammaThree\n`);
    const pre2 = await previewImport(op, [{ filename: 'day2.csv', data: day2 }], null, 'req');
    if (pre2.needsMapping) throw new Error('header suggestion failed');
    const done = await commitImport(op, pre2.batchId, pre2.previewVersion, 'req');
    expect(done.stats).toMatchObject({ IMPORTED: 1, UNCHANGED: 1, CONFLICT: 1 });
    const after = await pool().query<{ nickname: string }>(`SELECT nickname FROM customers WHERE brand_id = $1`, [`M${tag}2`]);
    expect(after.rows[0]!.nickname).toBe('betaTwo');
    const elig = await pool().query<{ n: number }>(`SELECT count(*)::int AS n FROM eligibilities WHERE campaign_id = $1`, [c.id]);
    expect(elig.rows[0]!.n).toBe(3);

    const who = await pool().query<{ id: string }>(`SELECT id FROM customers WHERE brand_id = $1`, [`M${tag}1`]);
    await verifyCustomer(c.slug, (await acceptTerms(c.slug, null, 'V1')).newToken, 'AlphaOne', p1, 'ip-sheet');
    const d = await drawOnce(c, { id: who.rows[0]!.id, brandId: `M${tag}1`, mobile: p1 });
    const csv = (await exportWinners(op, {}, 'csv', 'req', 'sheet')).body.toString('utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
    expect(csv[0]!.split(',').map((h) => h.replace(/"/g, ''))).toEqual([...SHEET_HEADERS]);
    expect(csv).toHaveLength(2);
    expect(csv[1]).toMatch(/^"?\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);
    expect(csv[1]).toContain(`M${tag}1`);
    expect(csv[1]).toContain('AlphaOne');
    expect(csv[1]).toContain(d.result.reward!.displayValue);
    const audit = await pool().query<{ changes: { layout: string } }>(`SELECT redacted_changes AS changes FROM audit_events WHERE campaign_id = $1 AND action = 'WINNERS_EXPORTED'`, [c.id]);
    expect(audit.rows[0]!.changes.layout).toBe('sheet');
  });
});

describe('collection sheet queue (22 Dec review)', () => {
  const ENV = { url: process.env.SHEET_WEBHOOK_URL, secret: process.env.SHEET_WEBHOOK_SECRET };
  const setEnv = (url?: string, secret?: string) => {
    if (url === undefined) delete process.env.SHEET_WEBHOOK_URL; else process.env.SHEET_WEBHOOK_URL = url;
    if (secret === undefined) delete process.env.SHEET_WEBHOOK_SECRET; else process.env.SHEET_WEBHOOK_SECRET = secret;
  };
  afterAll(() => setEnv(ENV.url, ENV.secret));
  const outbox = async (c: TestCampaign) => (await pool().query<{ status: string; attempts: number; last_error: string | null }>(`SELECT status, attempts, last_error FROM sheet_outbox WHERE campaign_id = $1 ORDER BY created_at`, [c.id])).rows;
  const enable = (c: TestCampaign) => pool().query(`UPDATE campaigns SET config = coalesce(config, '{}'::jsonb) || '{"sheetSync": true}'::jsonb WHERE id = $1`, [c.id]);

  it('a campaign without the setting queues nothing', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 5 }] });
    await drawOnce(c, await makeCustomer(c));
    expect(await outbox(c)).toEqual([]);
  });

  it('every committed draw is queued once; nothing is sent until the server has an address; a failed send keeps the row', async () => {
    const c = await makeCampaign({ rewardMode: 'ALLOW_NO_REWARD', noRewardWeight: 50, rewards: [{ name: 'P$', weight: 50, stock: 5 }] });
    await enable(c);
    const winner = await makeCustomer(c);
    const loser = await makeCustomer(c);
    await pool().query(`UPDATE customers SET nickname = 'SheetNick' WHERE id = $1`, [winner.id]);
    const won = await drawOnce(c, winner, { rng: () => 0 });
    const key = 'k'.repeat(32);
    await drawOnce(c, loser, { rng: (t) => t - 1 }, key);
    // replaying the same request never queues a second row
    await drawOnce(c, loser, { rng: () => 0 }, key).catch(() => undefined);
    expect(await outbox(c)).toEqual([{ status: 'PENDING', attempts: 0, last_error: null }, { status: 'PENDING', attempts: 0, last_error: null }]);

    let calls = 0;
    const never: typeof fetch = async () => { calls++; return new Response('{}'); };
    setEnv(undefined, undefined);
    expect(await flushSheetOutbox(c.id, never)).toEqual({ configured: false, sent: 0, failed: 0 });
    expect(calls).toBe(0);
    expect(await sheetSyncStatus(c.id, true)).toMatchObject({ configured: false, pending: 2, sent: 0 });

    // only a Google Apps Script address over https is accepted, with a real secret
    setEnv('https://example.com/hook', 's'.repeat(32));
    await expect(flushSheetOutbox(c.id, never)).rejects.toThrow(/script\.google\.com/);
    setEnv('https://script.google.com/macros/s/TEST/exec', 'short');
    await expect(flushSheetOutbox(c.id, never)).rejects.toThrow(/SECRET/);
    expect(calls).toBe(0);

    setEnv('https://script.google.com/macros/s/TEST/exec', 's'.repeat(32));
    const down: typeof fetch = async () => new Response('nope', { status: 500 });
    expect(await flushSheetOutbox(c.id, down)).toEqual({ configured: true, sent: 0, failed: 2 });
    expect(await outbox(c)).toEqual([{ status: 'PENDING', attempts: 1, last_error: 'HTTP_500' }, { status: 'PENDING', attempts: 1, last_error: 'HTTP_500' }]);
    const wrongAnswer: typeof fetch = async () => new Response('<html>login</html>');
    expect((await flushSheetOutbox(c.id, wrongAnswer)).failed).toBe(2);

    const seen: { url: string; body: { secret: string; headers: string[]; rows: { reference: string; cells: string[] }[] } }[] = [];
    const ok: typeof fetch = async (url, init) => { seen.push({ url: String(url), body: JSON.parse(String(init?.body)) }); return Response.json({ ok: true }); };
    expect(await flushSheetOutbox(c.id, ok)).toEqual({ configured: true, sent: 2, failed: 0 });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe('https://script.google.com/macros/s/TEST/exec');
    expect(seen[0]!.body.secret).toBe('s'.repeat(32));
    expect(seen[0]!.body.headers).toEqual([...SHEET_HEADERS]);
    const [first, second] = seen[0]!.body.rows;
    expect(first!.reference).toBe(won.result.reference);
    expect(first!.cells.slice(1)).toEqual([winner.brandId, winner.mobile, 'SheetNick', won.result.reward!.displayValue]);
    expect(first!.cells[0]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(second!.cells.slice(1)).toEqual([loser.brandId, loser.mobile, '', 'ไม่ได้รับรางวัล']);
    expect((await outbox(c)).map((r) => r.status)).toEqual(['SENT', 'SENT']);
    // nothing left: a second run sends nothing again
    expect(await flushSheetOutbox(c.id, ok)).toEqual({ configured: true, sent: 0, failed: 0 });
    expect(seen).toHaveLength(1);
    expect(await sheetSyncStatus(c.id, true)).toMatchObject({ configured: true, pending: 0, sent: 2, failedAttempts: 0, lastError: null });
  });
});

// 23 Dec 2026: the member data supplied for the campaign holds phone numbers only (docs/22).
describe('verification by phone alone + phone-only member upload', () => {
  const phoneCampaign = () => makeCampaign({ config: { mock: true, defaultChances: 1, verifyBy: 'PHONE', importPolicy: { sameMobileMultipleIds: 'CONFLICT', allowZeroChances: false } } });
  const verify = async (c: TestCampaign, id: string, mobile: string) => verifyCustomer(c.slug, (await acceptTerms(c.slug, null, 'V1')).newToken, id, mobile, `ip-${Math.random()}`);
  const ph = (n: number) => `0855${String(Math.floor(Math.random() * 90000) + 10000)}${n}`;

  it('the registered phone is enough; whatever is sent as an ID is ignored; unknown phones and non-members of this campaign look the same', async () => {
    const c = await phoneCampaign();
    const other = await phoneCampaign();
    const cust = await rawCustomer(c);
    const outsider = await rawCustomer(other);
    expect((await verify(c, '', cust.mobile)).remaining).toBe(1);
    expect((await verify(c, 'anything at all', cust.mobile)).remaining).toBe(1);
    expect(await errCode(verify(c, '', '0899999999'))).toBe('INVALID_VERIFICATION');
    expect(await errCode(verify(c, cust.brandId, 'not a phone'))).toBe('INVALID_VERIFICATION');
    expect(await errCode(verify(c, '', outsider.mobile))).toBe('INVALID_VERIFICATION');
  });

  it('one chance per phone: a second sign-in sees the first result and cannot draw again', async () => {
    const c = await phoneCampaign();
    const cust = await rawCustomer(c);
    await verify(c, '', cust.mobile);
    const d = await drawOnce(c, cust);
    expect(await verify(c, '', cust.mobile)).toMatchObject({ remaining: 0, hasHistory: true });
    expect((await ownResults(pool(), c.id, cust.id)).results.map((r) => r.reference)).toEqual([d.result.reference]);
    expect((await snapshot(c)).draws).toBe(1);
  });

  it('other campaigns still need the ID: an empty ID never verifies, and a file without an ID column is refused', async () => {
    const c = await makeCampaign();
    const cust = await rawCustomer(c);
    expect(await errCode(verify(c, '', cust.mobile))).toBe('INVALID_VERIFICATION');
    const op = await makeAdmin(c, ['OWNER']);
    expect(await errCode(previewImport(op, [{ filename: 'p.csv', data: Buffer.from(`phone\n${ph(1)}\n`) }], { brandId: null, mobile: 'phone' }, 'req'))).toBe('ID_COLUMN_REQUIRED');
  });

  it('imports a phone-only list, counts each phone once, and the daily file adds only the new phones', async () => {
    const c = await phoneCampaign();
    const op = await makeAdmin(c, ['OWNER']);
    const p1 = ph(1), p2 = ph(2), p3 = ph(3);
    // p2 appears twice (once written with +66); one row is not a phone
    const day1 = Buffer.from(`phone\n${p1}\n${p2}\n+66${p2.slice(1)}\n12345\n`);
    const first = await previewImport(op, [{ filename: 'phones-01.csv', data: day1 }], null, 'req');
    expect(first.needsMapping).toBe(true); // no ID column in the file: the admin confirms "phone only"
    const pre = await previewImport(op, [{ filename: 'phones-01.csv', data: day1 }], { brandId: null, mobile: 'phone' }, 'req');
    if (pre.needsMapping) throw new Error('mapping refused');
    expect(pre.stats).toMatchObject({ NEW: 2, DUPLICATE: 1, INVALID: 1 });
    await commitImport(op, pre.batchId, pre.previewVersion, 'req');
    expect((await verify(c, '', p1)).remaining).toBe(1);
    expect((await verify(c, '', p2)).remaining).toBe(1);

    const members = await pool().query<{ brand_id: string; normalized_mobile: string }>(`SELECT brand_id, normalized_mobile FROM customers WHERE normalized_mobile = ANY($1::text[])`, [[p1, p2]]);
    expect(members.rowCount).toBe(2);
    for (const m of members.rows) { expect(m.brand_id).toMatch(/^TEL-[0-9a-f]{20}$/); expect(m.brand_id).not.toContain(m.normalized_mobile.slice(1)); }

    // next day: the same phones again + one new
    const day2 = Buffer.from(`phone\n${p1}\n${p2}\n${p3}\n`);
    const pre2 = await previewImport(op, [{ filename: 'phones-02.csv', data: day2 }], { brandId: null, mobile: 'phone' }, 'req');
    if (pre2.needsMapping) throw new Error('mapping refused');
    expect(pre2.stats).toMatchObject({ NEW: 1, UNCHANGED: 2 });
    await commitImport(op, pre2.batchId, pre2.previewVersion, 'req');
    const elig = await pool().query<{ total_chances: number; used_chances: number }>(
      `SELECT e.total_chances, e.used_chances FROM eligibilities e JOIN customers cu ON cu.id = e.customer_id WHERE e.campaign_id = $1 AND cu.normalized_mobile = ANY($2::text[])`, [c.id, [p1, p2, p3]]);
    expect(elig.rows).toEqual([{ total_chances: 1, used_chances: 0 }, { total_chances: 1, used_chances: 0 }, { total_chances: 1, used_chances: 0 }]);
  });

  it('keeps the account ID where the file has one for the phone; a phone already in the campaign is never added twice or sent to conflict', async () => {
    const c = await phoneCampaign();
    const op = await makeAdmin(c, ['OWNER']);
    const tag = Math.random().toString(36).slice(2, 8).toUpperCase();
    const p1 = ph(4), p2 = ph(5), p3 = ph(6);
    const day1 = Buffer.from(`phone,id\n${p1},T${tag}1\n${p2},\n`);
    const pre = await previewImport(op, [{ filename: 'phones-01.csv', data: day1 }], null, 'req');
    if (pre.needsMapping) throw new Error('header suggestion failed');
    expect(pre.mapping).toMatchObject({ brandId: 'id', mobile: 'phone' });
    expect(pre.stats).toMatchObject({ NEW: 2, INVALID: 0 });
    await commitImport(op, pre.batchId, pre.previewVersion, 'req');
    const got = await pool().query<{ brand_id: string; normalized_mobile: string }>(`SELECT brand_id, normalized_mobile FROM customers WHERE normalized_mobile = ANY($1::text[]) ORDER BY normalized_mobile`, [[p1, p2]]);
    expect(got.rows.find((r) => r.normalized_mobile === p1)!.brand_id).toBe(`T${tag}1`);
    expect(got.rows.find((r) => r.normalized_mobile === p2)!.brand_id).toMatch(/^TEL-/);
    expect((await verify(c, '', p1)).remaining).toBe(1); // still verified by phone alone

    // later file: p1 comes without its ID, p2 now comes with one, p3 is new
    const day2 = Buffer.from(`phone,id\n${p1},\n${p2},T${tag}2\n${p3},T${tag}3\n`);
    const pre2 = await previewImport(op, [{ filename: 'phones-02.csv', data: day2 }], null, 'req');
    if (pre2.needsMapping) throw new Error('header suggestion failed');
    expect(pre2.stats).toMatchObject({ NEW: 1, UNCHANGED: 2, CONFLICT: 0 });
    const done = await commitImport(op, pre2.batchId, pre2.previewVersion, 'req');
    expect(done.stats).toMatchObject({ IMPORTED: 1, UNCHANGED: 2, CONFLICT: 0 });
    const n = await pool().query(`SELECT 1 FROM customers WHERE normalized_mobile = ANY($1::text[])`, [[p1, p2, p3]]);
    expect(n.rowCount).toBe(3); // one record per phone
  });

  it('collectNickname: the nickname must be typed and is stored, but only the phone decides; after the draw the stored nickname stays', async () => {
    const c = await makeCampaign({ config: { mock: true, defaultChances: 1, verifyBy: 'PHONE', collectNickname: true } });
    const cust = await rawCustomer(c);
    const nickOf = async () => (await pool().query<{ nickname: string | null }>(`SELECT nickname FROM customers WHERE id = $1`, [cust.id])).rows[0]!.nickname;
    expect(await errCode(verify(c, '', cust.mobile))).toBe('INVALID_VERIFICATION'); // nickname missing
    expect(await errCode(verify(c, 'Somebody', '0899999999'))).toBe('INVALID_VERIFICATION'); // nickname alone is never enough
    expect(await nickOf()).toBeNull();
    expect((await verify(c, 'FirstTry', cust.mobile)).remaining).toBe(1);
    expect(await nickOf()).toBe('FirstTry');
    await verify(c, 'Corrected', cust.mobile); // not drawn yet: a correction is kept
    expect(await nickOf()).toBe('Corrected');
    await drawOnce(c, cust);
    expect(await verify(c, 'SomethingElse', cust.mobile)).toMatchObject({ remaining: 0, hasHistory: true });
    expect(await nickOf()).toBe('Corrected');
  });

  it('a member typed in by hand follows the import rules: phone alone or phone + ID, never a second entry for the same phone or ID', async () => {
    const c = await phoneCampaign();
    const op = await makeAdmin(c, ['OWNER']);
    const count = async () => Number((await pool().query(`SELECT count(*) AS n FROM eligibilities WHERE campaign_id = $1`, [c.id])).rows[0].n);
    const p1 = ph(1), p2 = ph(2), p3 = ph(3);
    const id2 = `M${Math.floor(Math.random() * 1e9)}`;
    expect(await addMember(op, { mobile: p1, reason: 'manual add' }, 'req')).toMatchObject({ totalChances: 1, idTyped: false });
    expect(await addMember(op, { mobile: `+66${p2.slice(1)}`, brandId: ` ${id2} `, reason: 'manual add' }, 'req')).toMatchObject({ totalChances: 1, idTyped: true });
    expect((await pool().query(`SELECT brand_id FROM customers WHERE normalized_mobile = $1`, [p2])).rows[0].brand_id).toBe(id2);
    expect((await verify(c, '', p1)).remaining).toBe(1);
    expect((await verify(c, '', p2)).remaining).toBe(1);
    expect(await errCode(addMember(op, { mobile: p1, reason: 'again' }, 'req'))).toBe('ALREADY_MEMBER');
    expect(await errCode(addMember(op, { mobile: p1, brandId: 'OTHER-ID', reason: 'again' }, 'req'))).toBe('PHONE_ALREADY_MEMBER');
    expect(await errCode(addMember(op, { mobile: p3, brandId: id2, reason: 'again' }, 'req'))).toBe('PHONE_MISMATCH_EXISTING');
    expect(await errCode(addMember(op, { mobile: '12345', reason: 'bad' }, 'req'))).toBe('INVALID_MOBILE');
    expect(await errCode(addMember(op, { mobile: p3, totalChances: 0, reason: 'bad' }, 'req'))).toBe('CHANCES_REQUIRED');
    expect(await count()).toBe(2);
    const audit = (await pool().query(`SELECT redacted_changes::text AS t FROM audit_events WHERE campaign_id = $1 AND action = 'MEMBER_ADDED'`, [c.id])).rows;
    expect(audit).toHaveLength(2);
    for (const a of audit) { expect(a.t).not.toContain(p1); expect(a.t).not.toContain(p2); expect(a.t).not.toContain(id2); }
    // A phone the system already knows (here: with an ID, from the first campaign) joins another phone campaign without retyping the ID.
    const second = await phoneCampaign();
    const op2 = await makeAdmin(second, ['OWNER']);
    await addMember(op2, { mobile: p2, reason: 'same person, second campaign' }, 'req');
    expect(Number((await pool().query(`SELECT count(*) AS n FROM customers WHERE normalized_mobile = $1`, [p2])).rows[0].n)).toBe(1);
    expect((await verify(second, '', p2)).remaining).toBe(1);
    // A campaign that verifies by ID needs the ID.
    const other = await makeCampaign();
    expect(await errCode(addMember(await makeAdmin(other, ['OWNER']), { mobile: p3, reason: 'no id' }, 'req'))).toBe('ID_REQUIRED');
  });

  it('the ID of an existing member can be corrected: phone, chance and result stay; a taken ID or a member shared with another campaign is refused', async () => {
    const c = await phoneCampaign();
    const op = await makeAdmin(c, ['OWNER']);
    const p1 = ph(1), p2 = ph(2);
    const idA = `A${Math.floor(Math.random() * 1e9)}`, idB = `B${Math.floor(Math.random() * 1e9)}`;
    const m1 = await addMember(op, { mobile: p1, reason: 'manual add' }, 'req');
    await addMember(op, { mobile: p2, brandId: idB, reason: 'manual add' }, 'req');
    expect(await errCode(changeMemberId(op, m1.customerId, { brandId: idB, reason: 'fix' }, 'req'))).toBe('ID_IN_USE');
    expect(await errCode(changeMemberId(op, m1.customerId, { brandId: '   ', reason: 'fix' }, 'req'))).toBe('INVALID_BRAND_ID');
    await changeMemberId(op, m1.customerId, { brandId: ` ${idA} `, reason: 'fix' }, 'req');
    expect(await errCode(changeMemberId(op, m1.customerId, { brandId: idA, reason: 'fix' }, 'req'))).toBe('ID_UNCHANGED');
    expect(await customerDetail(op, m1.customerId)).toMatchObject({ brandId: idA, mobile: p1, totalChances: 1, usedChances: 0 });
    expect((await verify(c, '', p1)).remaining).toBe(1);
    const audit = (await pool().query(`SELECT redacted_changes::text AS t FROM audit_events WHERE campaign_id = $1 AND action = 'MEMBER_ID_CHANGED'`, [c.id])).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0].t).not.toContain(idA);
    // Someone from another campaign's list is not reachable from here, and a shared member is not changed from here.
    const other = await phoneCampaign();
    const outsider = await rawCustomer(other);
    expect(await errCode(changeMemberId(op, outsider.id, { brandId: 'X-1', reason: 'fix' }, 'req'))).toBe('NOT_FOUND');
    await pool().query(`INSERT INTO eligibilities(campaign_id, customer_id, total_chances) VALUES ($1, $2, 1)`, [other.id, m1.customerId]);
    expect(await errCode(changeMemberId(op, m1.customerId, { brandId: 'X-2', reason: 'fix' }, 'req'))).toBe('MEMBER_IN_OTHER_CAMPAIGN');
  });
});
