import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoGateway, DEFAULT_CONTROLS, DEMO_CUSTOMERS, DEMO_REWARDS, SIMULATION_LABEL, type DemoControls } from '@/demo/mock-gateway';
import { allowAttempt, checkAccessCode, demoConfigured, sameOrigin } from '@/demo/auth';
import type { GatewayError } from '@/lib/types';

const code = async (p: Promise<unknown>): Promise<string> => p.then(() => 'OK', (e: GatewayError) => e.code);
const who = DEMO_CUSTOMERS[0];

async function ready(controls: Partial<DemoControls> = {}) {
  const store = createDemoGateway({ ...DEFAULT_CONTROLS, ...controls });
  const g = store.gateway;
  await g.acceptTerms((await g.terms()).version);
  await g.verify(who.brandId, who.mobile);
  return { ...store, g };
}

describe('isolated demo gateway (T34)', () => {
  it('uses fake identities and a visible simulation label', () => {
    expect(SIMULATION_LABEL.length).toBeGreaterThan(5);
    for (const c of DEMO_CUSTOMERS) expect(c.brandId.startsWith('DEMO')).toBe(true);
    expect(DEMO_REWARDS.length).toBeGreaterThan(0);
  });
  it('still enforces the flow: terms → verify → one draw per chance', async () => {
    const { gateway: g } = createDemoGateway(DEFAULT_CONTROLS);
    expect(await code(g.me())).toBe('SESSION_EXPIRED');
    expect(await code(g.verify(who.brandId, who.mobile))).toBe('TERMS_REQUIRED');
    expect(await code(g.acceptTerms('OTHER'))).toBe('TERMS_VERSION_MISMATCH');
    await g.acceptTerms((await g.terms()).version);
    expect(await code(g.verify(who.brandId, '0899999999'))).toBe('INVALID_VERIFICATION');
    expect(await code(g.verify('NOPE', who.mobile))).toBe('INVALID_VERIFICATION');
    await g.verify(` ${who.brandId} `, '+66800000001');
    const me = await g.me();
    expect(me.status).toBe('CAN_DRAW');
    expect(await code(g.draw('wrong-intent', 1, 'k'))).toBe('INTENT_STALE');
    const out = await g.draw(me.intentId!, 3, 'k');
    expect(out.draw.reference).toMatch(/^DEMO-/);
    expect(out).not.toHaveProperty('result'); // sealed: the simulated reward is not in the draw answer
    expect(out.remaining).toBe(0);
    expect((await g.me()).status).toBe('REVEAL_PENDING');
    expect((await g.results()).results).toHaveLength(0);
    expect((await g.results()).sealed.map((s) => s.reference)).toEqual([out.draw.reference]);
    expect(await code(g.draw(me.intentId!, 3, 'k'))).toBe('RESULT_PENDING');
    expect(await code(g.acknowledge(out.draw.reference))).toBe('REVEAL_REQUIRED');
    const shown = await g.reveal(out.draw.reference);
    expect(await g.reveal(out.draw.reference)).toEqual(shown); // tapping twice shows the same simulated result
    expect((await g.me()).status).toBe('RESULT_PENDING');
    await g.acknowledge(out.draw.reference);
    expect((await g.me()).status).toBe('NO_CHANCES');
    const bundle = await g.results();
    expect(bundle.results).toHaveLength(1);
    expect(bundle.owner.brandId).toBe(who.brandId);
    expect(bundle.csUrl).toBeNull(); // the demo never links to a real CS channel
  });
  it('shows exactly the outcome the presenter selected, and can change it between draws', async () => {
    const target = DEMO_REWARDS[DEMO_REWARDS.length - 1]!;
    const { g, setControls } = await ready({ forced: target.id, chances: 2 });
    const first = await g.draw((await g.me()).intentId!, 1, 'k1');
    expect((await g.reveal(first.draw.reference)).reward?.displayValue).toBe(target.displayValue);
    await g.acknowledge(first.draw.reference);
    setControls({ ...DEFAULT_CONTROLS, forced: 'NO_REWARD', chances: 2 });
    const second = await g.draw((await g.me()).intentId!, 2, 'k2');
    const secondResult = await g.reveal(second.draw.reference);
    expect(secondResult.outcome).toBe('NO_REWARD');
    expect(secondResult.reward).toBeNull();
    expect(secondResult.claimStatus).toBe('NOT_APPLICABLE');
  });
  it('does not consume a chance when the selection is unknown or the simulated campaign is not active', async () => {
    const { g, setControls } = await ready({ forced: 'does-not-exist' });
    const me = await g.me();
    expect(await code(g.draw(me.intentId!, 1, 'k'))).toBe('POOL_UNAVAILABLE');
    expect((await g.me()).remaining).toBe(1);
    setControls({ ...DEFAULT_CONTROLS, state: 'ENDED' });
    expect((await g.me()).status).toBe('CAMPAIGN_NOT_ACTIVE');
    expect(await code(g.draw(me.intentId!, 1, 'k'))).toBe('CAMPAIGN_NOT_ACTIVE');
  });
  it('random mode only ever returns mock rewards', async () => {
    const ids = new Set(DEMO_REWARDS.map((r) => r.displayValue));
    for (let i = 0; i < 25; i++) {
      const { g } = await ready();
      const out = await g.draw((await g.me()).intentId!, 1, 'k');
      expect(ids.has((await g.reveal(out.draw.reference)).reward!.displayValue)).toBe(true);
    }
  });
});

describe('demo access gate', () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  it('fails closed without a strong configuration', () => {
    vi.stubEnv('DEMO_AUTH_SECRET', '');
    vi.stubEnv('DEMO_ACCESS_CODE', '');
    expect(demoConfigured()).toBe(false);
    expect(checkAccessCode('')).toBe(false);
    vi.stubEnv('DEMO_AUTH_SECRET', 's'.repeat(32));
    vi.stubEnv('DEMO_ACCESS_CODE', 'short');
    expect(demoConfigured()).toBe(false);
    expect(checkAccessCode('short')).toBe(false);
  });
  it('accepts only the exact access code', () => {
    vi.stubEnv('DEMO_AUTH_SECRET', 's'.repeat(32));
    vi.stubEnv('DEMO_ACCESS_CODE', 'correct-horse-battery');
    expect(demoConfigured()).toBe(true);
    expect(checkAccessCode('correct-horse-battery')).toBe(true);
    for (const bad of ['', 'correct-horse-batter', 'correct-horse-battery ', 'CORRECT-HORSE-BATTERY']) expect(checkAccessCode(bad), bad).toBe(false);
  });
  it('limits attempts per address and resets after the window', () => {
    const ip = `unit-${Math.random()}`;
    const t = 1_000_000;
    for (let i = 0; i < 5; i++) expect(allowAttempt(ip, t + i)).toBe(true);
    expect(allowAttempt(ip, t + 10)).toBe(false);
    expect(allowAttempt(`${ip}-other`, t + 10)).toBe(true);
    expect(allowAttempt(ip, t + 60_001)).toBe(true);
  });
  it('requires the custom header and a same-origin Origin', () => {
    const req = (h: Record<string, string>) => new Request('http://demo.local/api/demo/login', { method: 'POST', headers: { host: 'demo.local', ...h } });
    expect(sameOrigin(req({}))).toBe(false);
    expect(sameOrigin(req({ 'x-requested-with': 'fetch' }))).toBe(true);
    expect(sameOrigin(req({ 'x-requested-with': 'fetch', origin: 'http://demo.local' }))).toBe(true);
    expect(sameOrigin(req({ 'x-requested-with': 'fetch', origin: 'https://evil.example' }))).toBe(false);
    expect(sameOrigin(req({ 'x-requested-with': 'fetch', origin: 'null' }))).toBe(false);
  });
});
