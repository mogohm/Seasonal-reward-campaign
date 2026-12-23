import { describe, expect, it } from 'vitest';
import { cleanBrandId, maskBrandId, maskMobile, normalizeMobile } from '@/lib/phone';
import { csvCell, neutralizeFormula, parseCsv, toCsv } from '@/lib/csv';
import { formatPeriod, msg } from '@/lib/messages';
import { pickStable } from '@/lib/messages';
import { buildPool, effectiveOdds, pickByRoll, totalWeight, type PoolReward } from '@/server/rewards/pool';
import { can, permissionsOf, ROLES } from '@/server/auth/permissions';
import { evaluateReadiness, type ReadinessInput } from '@/server/settings/readiness';
import { configSchema, DECISION_IDS } from '@/server/settings/config';
import { getTheme, hasTheme, isAllowedAsset, themeKeys } from '@/themes/registry';
import { parseFile, suggestMapping, validateRows } from '@/server/imports/parse';

describe('phone & Brand ID normalisation (T04)', () => {
  it('normalises Thai mobile formats to 0XXXXXXXXX', () => {
    for (const v of ['0812345678', '081-234-5678', '081 234 5678', '+66812345678', '+66 81 234 5678', '66812345678', '0066812345678', '(081) 234.5678', '  0812345678  ']) expect(normalizeMobile(v), v).toBe('0812345678');
  });
  it('rejects malformed numbers and non-strings', () => {
    for (const v of ['', '12345', '081234567', '08123456789', '0212345678', '0012345678', 'abcdefghij', '+1 202 555 0100', '08१2345678', null, undefined, 812345678, {}]) expect(normalizeMobile(v), String(v)).toBeNull();
  });
  it('keeps Brand ID as an opaque string: leading zeros and case preserved, only outer whitespace trimmed', () => {
    expect(cleanBrandId('  00001234 ')).toBe('00001234');
    expect(cleanBrandId('aBc-01')).toBe('aBc-01');
    expect(cleanBrandId(1234)).toBeNull();
    expect(cleanBrandId('')).toBeNull();
    expect(cleanBrandId('   ')).toBeNull();
    expect(cleanBrandId('x'.repeat(65))).toBeNull();
    expect(cleanBrandId('ab\u0000cd')).toBeNull();
    expect(cleanBrandId('ab\ncd')).toBeNull();
  });
  it('masks identifiers without revealing the middle', () => {
    expect(maskMobile('0812345678')).toBe('08••••••78');
    expect(maskMobile('123')).toBe('•••');
    expect(maskBrandId('00001234')).toBe('00••••34');
    expect(maskBrandId('AB')).toBe('••');
    expect(maskBrandId('ABCD')).toBe('•••D');
  });
});

describe('CSV safety (T32)', () => {
  it('neutralises formula-leading cells', () => {
    for (const v of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx', '\rx']) expect(neutralizeFormula(v)).toBe(`'${v}`);
    expect(neutralizeFormula('safe')).toBe('safe');
    expect(neutralizeFormula('0812345678')).toBe('0812345678');
  });
  it('quotes every cell and round-trips through the parser, including quotes, commas and new lines', () => {
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell(null)).toBe('""');
    const rows = [['00001234', 'a,b', 'line1\nline2', 'say "hi"'], ['=HYPERLINK("x")', '', 'ไทย', '0']];
    const out = toCsv(['A', 'B', 'C', 'D'], rows);
    expect(out.charCodeAt(0)).toBe(0xfeff);
    const back = parseCsv(out);
    expect(back[0]).toEqual(['A', 'B', 'C', 'D']);
    expect(back[1]).toEqual(rows[0]);
    expect(back[2]).toEqual(["'=HYPERLINK(\"x\")", '', 'ไทย', '0']);
  });
  it('rejects an unterminated quoted field', () => {
    expect(() => parseCsv('a,"b')).toThrow();
  });
});

describe('messages', () => {
  it('falls back safely and formats the period with an exclusive end', () => {
    expect(msg('NOPE')).toBe(msg('INTERNAL'));
    expect(msg('NOPE', 'custom')).toBe('custom');
    // 15 Dec 00:00 +07 → 1 Jan 00:00 +07 (exclusive) is displayed as 15 – 31 Dec.
    const p = formatPeriod('2026-12-14T17:00:00.000Z', '2026-12-31T17:00:00.000Z');
    expect(p).toContain('15');
    expect(p).toContain('31');
    expect(p).not.toContain('1 ม.ค.');
    expect(formatPeriod(null, null)).toBeNull();
  });
});

const R = (id: string, weight: number, stockRemaining: number, o: Partial<PoolReward> = {}): PoolReward => ({ id, weight, stockRemaining, locked: false, active: true, ...o });

describe('weighted pool (T08, T09)', () => {
  it('includes only active, unlocked, in-stock, positive-weight rewards', () => {
    const pool = buildPool([R('a', 60, 10), R('b', 30, 0), R('c', 10, 5, { locked: true }), R('d', 5, 5, { active: false }), R('e', 0, 5), R('f', 1, 1)], null);
    expect(pool.map((p) => p.rewardId)).toEqual(['a', 'f']);
  });
  it('returns an empty pool when nothing is distributable, even in no-reward mode', () => {
    expect(buildPool([R('a', 60, 0), R('b', 30, 3, { locked: true })], null)).toEqual([]);
    expect(buildPool([R('a', 60, 0)], 50)).toEqual([]);
    expect(buildPool([], 50)).toEqual([]);
  });
  it('adds the explicit no-reward entry only when configured, and validates its weight', () => {
    expect(buildPool([R('a', 60, 1)], 40)).toEqual([{ rewardId: 'a', weight: 60 }, { rewardId: null, weight: 40 }]);
    expect(() => buildPool([R('a', 60, 1)], 0)).toThrow();
    expect(() => buildPool([R('a', 60, 1)], 1.5)).toThrow();
  });
  it('maps every roll to exactly one entry with exact integer boundaries', () => {
    const pool = buildPool([R('a', 60, 1), R('b', 30, 1), R('c', 10, 1)], null);
    expect(totalWeight(pool)).toBe(100);
    const counts: Record<string, number> = {};
    for (let roll = 0; roll < 100; roll++) { const id = pickByRoll(pool, roll).rewardId!; counts[id] = (counts[id] ?? 0) + 1; }
    expect(counts).toEqual({ a: 60, b: 30, c: 10 });
    expect(pickByRoll(pool, 59).rewardId).toBe('a');
    expect(pickByRoll(pool, 60).rewardId).toBe('b');
    expect(pickByRoll(pool, 99).rewardId).toBe('c');
    for (const bad of [-1, 100, 1.5, Number.NaN]) expect(() => pickByRoll(pool, bad)).toThrow();
  });
  it('renormalises odds over the remaining rewards when one is locked or out of stock', () => {
    const odds = effectiveOdds([R('a', 60, 1), R('b', 30, 0), R('c', 10, 1)], null);
    expect(odds.byReward).toEqual({ a: 85.7143, b: 0, c: 14.2857 });
    expect(effectiveOdds([R('a', 50, 1)], 50)).toEqual({ byReward: { a: 50 }, noReward: 50 });
    expect(effectiveOdds([R('a', 50, 0)], 50)).toEqual({ byReward: { a: 0 }, noReward: 0 });
  });
  it('rejects absurd weights', () => {
    expect(() => totalWeight([{ rewardId: 'a', weight: 2 ** 48 }])).toThrow();
    expect(() => totalWeight([{ rewardId: 'a', weight: -1 }])).toThrow();
  });
});

describe('permission matrix (T27, T32)', () => {
  it('denies by default and for unknown roles', () => {
    expect(can([], 'dashboard.view')).toBe(false);
    expect(can(['HACKER'], 'rewards.edit')).toBe(false);
    expect(permissionsOf(['HACKER'])).toEqual([]);
  });
  it('keeps role boundaries', () => {
    expect(can(['CS'], 'winners.pii')).toBe(true);
    expect(can(['CS'], 'claims.update')).toBe(true);
    for (const p of ['claims.cancel', 'rewards.view', 'rewards.edit', 'customers.view', 'import.manage', 'settings.view', 'grants.manage', 'audit.viewAll', 'export.pii'] as const) expect(can(['CS'], p), p).toBe(false);
    expect(can(['OPERATION'], 'rewards.edit')).toBe(true);
    for (const p of ['winners.pii', 'customers.pii', 'claims.update', 'settings.publish', 'grants.manage', 'export.pii'] as const) expect(can(['OPERATION'], p), p).toBe(false);
    for (const p of ['rewards.edit', 'import.manage', 'eligibility.adjust', 'claims.update', 'settings.editDraft', 'winners.pii', 'customers.pii', 'export.pii'] as const) expect(can(['AUDITOR'], p), p).toBe(false);
    expect(can(['AUDITOR'], 'audit.viewAll')).toBe(true);
  });
  it('export needs EXPORTER plus a role that can read winners — even for the owner', () => {
    expect(can(['OWNER'], 'export.pii')).toBe(false);
    expect(can(['EXPORTER'], 'export.pii')).toBe(false);
    expect(can(['OWNER', 'EXPORTER'], 'export.pii')).toBe(true);
    expect(can(['CS', 'EXPORTER'], 'export.pii')).toBe(true);
    expect(permissionsOf(['EXPORTER'])).toEqual([]);
    expect(ROLES).toHaveLength(5);
  });
});

const approval = { approver: 'A. Approver', date: '2026-12-01', evidence: 'DOC-1' };
function readyInput(over: Partial<ReadinessInput> = {}, cfg: Record<string, unknown> = {}): ReadinessInput {
  return {
    appEnv: 'production', title: 'Campaign', themeKey: themeKeys()[0]!, startAt: new Date('2026-12-15T00:00:00+07:00'), endAtExclusive: new Date('2027-01-01T00:00:00+07:00'),
    rewardMode: 'GUARANTEED', redistribution: 'RENORMALIZE', noRewardWeight: null, termsVersion: 'v1', termsText: 'terms', privacyText: 'privacy',
    rewards: [R('a', 1, 1)],
    config: configSchema.parse({
      mock: false, copy: { tagline: 'x', couponOverview: 'y' }, brandLogo: '/themes/approved/logo.svg', timezone: 'Asia/Bangkok', defaultChances: 1, csUrl: 'https://cs.example.com/', claimPolicy: 'p',
      importPolicy: { sameMobileMultipleIds: 'CONFLICT', allowZeroChances: false }, securityPolicy: 's', peakConcurrency: 100, retentionPolicy: 'r',
      rewardConfigApproval: approval, uatApproval: approval, approvalEvidence: 'e', decisions: Object.fromEntries(DECISION_IDS.map((d) => [d, approval])), ...cfg,
    }),
    ...over,
  };
}

describe('activation readiness gate (T07, T45)', () => {
  it('is ready only when every approved setting is present', () => {
    const r = evaluateReadiness(readyInput());
    expect(r.missing).toEqual([]);
    expect(r.ready).toBe(true);
  });
  it('blocks mock configuration in production but tolerates it elsewhere', () => {
    expect(evaluateReadiness(readyInput({}, { mock: true })).ready).toBe(false);
    expect(evaluateReadiness(readyInput({ appEnv: 'local' }, { mock: true })).ready).toBe(true);
  });
  it('fails closed on each missing item', () => {
    const cases: [string, ReadinessInput][] = [
      ['title', readyInput({ title: ' ' })], ['theme', readyInput({ themeKey: 'unknown-theme' })], ['start', readyInput({ startAt: null })], ['end', readyInput({ endAtExclusive: null })],
      ['end before start', readyInput({ endAtExclusive: new Date('2026-12-01T00:00:00+07:00') })], ['reward mode', readyInput({ rewardMode: null })], ['redistribution', readyInput({ redistribution: null })],
      ['no-reward weight', readyInput({ rewardMode: 'ALLOW_NO_REWARD', noRewardWeight: null })], ['terms', readyInput({ termsVersion: null, termsText: null })], ['privacy', readyInput({ privacyText: '' })],
      ['no drawable reward', readyInput({ rewards: [R('a', 1, 0)] })], ['no rewards', readyInput({ rewards: [] })],
      ['cs url', readyInput({}, { csUrl: null })], ['default chances', readyInput({}, { defaultChances: null })], ['claim policy', readyInput({}, { claimPolicy: null })], ['import policy', readyInput({}, { importPolicy: null })],
      ['security policy', readyInput({}, { securityPolicy: null })], ['peak', readyInput({}, { peakConcurrency: null })], ['retention', readyInput({}, { retentionPolicy: null })],
      ['reward approval', readyInput({}, { rewardConfigApproval: null })], ['uat', readyInput({}, { uatApproval: null })], ['launch evidence', readyInput({}, { approvalEvidence: null })],
      ['logo', readyInput({}, { brandLogo: null })], ['copy', readyInput({}, { copy: null })],
      ...DECISION_IDS.map((d): [string, ReadinessInput] => [`decision ${d}`, readyInput({}, { decisions: Object.fromEntries(DECISION_IDS.filter((x) => x !== d).map((x) => [x, approval])) })]),
    ];
    for (const [name, input] of cases) {
      const r = evaluateReadiness(input);
      expect(r.ready, name).toBe(false);
      expect(r.missing.length, name).toBeGreaterThan(0);
    }
  });
  it('treats the placeholder logo as not approved for production', () => {
    const logo = getTheme(themeKeys()[0]!).assets.logo;
    expect(evaluateReadiness(readyInput({}, { brandLogo: logo })).ready).toBe(false);
  });
});

describe('configuration schema', () => {
  it('rejects unknown keys, non-https CS URLs and non-allow-listed assets', () => {
    expect(configSchema.safeParse({ surprise: 1 }).success).toBe(false);
    for (const csUrl of ['http://cs.example.com', 'javascript:alert(1)', 'not a url']) expect(configSchema.safeParse({ csUrl }).success, csUrl).toBe(false);
    for (const brandLogo of ['https://evil.example/x.svg', '/themes/../secret.svg', '/etc/passwd', '/themes/x/y.exe', '//evil.example/themes/a/b.svg']) expect(configSchema.safeParse({ brandLogo }).success, brandLogo).toBe(false);
    expect(configSchema.safeParse({ csUrl: 'https://cs.example.com/line', brandLogo: '/themes/christmas/logo.svg', giftCount: 6, referencePrefix: 'XM26' }).success).toBe(true);
    for (const bad of [{ giftCount: 4 }, { giftCount: 8 }, { referencePrefix: 'x' }, { defaultChances: -1 }, { defaultChances: 1.5 }]) expect(configSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});

describe('theme registry (T43)', () => {
  it('registers at least two seasons with valid, local-only assets', () => {
    expect(themeKeys().length).toBeGreaterThanOrEqual(2);
    for (const k of themeKeys()) {
      const t = getTheme(k);
      expect(hasTheme(k)).toBe(true);
      expect(t.giftCount).toBeGreaterThanOrEqual(5);
      expect(t.giftCount).toBeLessThanOrEqual(7);
      for (const p of [t.assets.background, t.assets.mobileBackground, t.assets.logo, t.assets.coupon]) expect(isAllowedAsset(p), p).toBe(true);
    }
    expect(hasTheme('constructor')).toBe(false);
    expect(hasTheme('__proto__')).toBe(false);
    expect(() => getTheme('nope')).toThrow();
  });
});

describe('import parsing & validation (T21, T22, T24)', () => {
  const rules = { defaultChances: 1, allowZeroChances: false, sameMobileMultipleIds: 'CONFLICT' as const, maxChances: 1000 };
  it('suggests a mapping from common header names', () => {
    const m = suggestMapping(['Brand ID', 'Registered Mobile', 'Total Chances']);
    expect(m).toEqual({ brandId: 'Brand ID', mobile: 'Registered Mobile', chances: 'Total Chances' });
  });
  it('phone-only campaigns: no ID column needed, the internal ID comes from the phone, and a numeric phone cell gets its leading 0 back', () => {
    const cell = (text: string, kind: 'string' | 'number') => ({ text, kind });
    const file = { filename: 'd.xlsx', hash: 'h', headers: ['username', 'amount'], rows: [
      { rowNo: 2, cells: [cell('0812345678', 'string'), cell('100', 'number')] },
      { rowNo: 3, cells: [cell('812345678', 'number'), cell('50', 'number')] },   // same member, leading 0 dropped by the spreadsheet
      { rowNo: 4, cells: [cell('912345678', 'number'), cell('50', 'number')] },
      { rowNo: 5, cells: [cell('212345678', 'number'), cell('50', 'number')] },   // 9 digits but not a mobile: refused
      { rowNo: 6, cells: [cell('8123456789', 'number'), cell('50', 'number')] },  // 10 digits without 0: refused
    ] };
    const rows = validateRows([file], { brandId: null, mobile: 'username', chances: null }, { ...rules, phoneOnly: true });
    expect(rows.map((r) => r.status)).toEqual(['NEW', 'DUPLICATE', 'NEW', 'INVALID', 'INVALID']);
    expect(rows[2]!.normalizedMobile).toBe('0912345678');
    expect(rows[0]!.brandId).toBe(rows[1]!.brandId);
    expect(rows[0]!.brandId).toMatch(/^TEL-[0-9a-f]{20}$/);
    expect(rows[3]!.reasons).toContain('MOBILE_NUMERIC_CELL');
    // without the campaign setting nothing is restored and the ID column stays mandatory
    const strict = validateRows([file], { brandId: null, mobile: 'username', chances: null }, rules);
    expect(strict.every((r) => r.status === 'INVALID')).toBe(true);
  });
  it('keeps IDs as text, normalises phones, and separates invalid / duplicate / conflicting rows', async () => {
    const csv = ['Brand ID,Registered Mobile,Total Chances', '00001234,081-234-5678,2', '00001234,0812345678,2', 'A2,12345,1', 'A3,0899999999,-1', 'A4,0899999998,abc', ',0899999997,1', 'A5,0811111111,1', 'A6,0811111111,1', 'A7,0822222222,0'].join('\n');
    const file = await parseFile('customers.csv', Buffer.from(csv), 1000);
    expect(file.headers).toEqual(['Brand ID', 'Registered Mobile', 'Total Chances']);
    const rows = validateRows([file], { brandId: 'Brand ID', mobile: 'Registered Mobile', chances: 'Total Chances' }, rules);
    const by = (id: string) => rows.filter((r) => r.brandId === id);
    expect(by('00001234')[0]).toMatchObject({ status: 'NEW', normalizedMobile: '0812345678', chances: 2 });
    expect(by('00001234')[1]!.status).toBe('DUPLICATE');
    expect(by('A2')[0]!.status).toBe('INVALID');
    expect(by('A3')[0]!.status).toBe('INVALID');
    expect(by('A4')[0]!.status).toBe('INVALID');
    expect(rows.find((r) => r.rowNo === 7)!.status).toBe('INVALID'); // blank Brand ID
    expect(by('A5')[0]!.status).toBe('CONFLICT'); // same mobile on two IDs → review
    expect(by('A6')[0]!.status).toBe('CONFLICT');
    expect(by('A7')[0]!.status).toBe('INVALID'); // zero chances not allowed by this policy
    expect(rows.filter((r) => r.status === 'NEW')).toHaveLength(1);
  });
  it('refuses unsupported or oversized files', async () => {
    await expect(parseFile('evil.exe', Buffer.from('x'), 10)).rejects.toThrow();
    await expect(parseFile('a.csv', Buffer.from('Brand ID,Mobile\n1,0812345678\n2,0812345679\n3,0812345670\n'), 2)).rejects.toThrow();
    await expect(parseFile('fake.xlsx', Buffer.from('this is not a zip'), 10)).rejects.toThrow();
  });
});

describe('TO_NO_REWARD redistribution (marketing brief: absolute win rates)', () => {
  const R = (id: string, weight: number, stockRemaining: number, over: Partial<PoolReward> = {}): PoolReward => ({ id, weight, stockRemaining, locked: false, active: true, ...over });
  it('moves the weight of prizes that cannot be drawn right now to no-reward, keeping the total constant', () => {
    const rewards = [R('grand', 1, 1, { available: false }), R('gone', 3, 0), R('small', 350, 350), R('off', 500, 10, { active: false })];
    expect(buildPool(rewards, 6510, 'TO_NO_REWARD')).toEqual([{ rewardId: 'small', weight: 350 }, { rewardId: null, weight: 6514 }]);
    // default policy unchanged: they simply leave the pool
    expect(buildPool(rewards, 6510)).toEqual([{ rewardId: 'small', weight: 350 }, { rewardId: null, weight: 6510 }]);
  });
  it('brief table: 490 prize weights + 6,510 = 7,000 gives the briefed rates', () => {
    const tiers: [string, number][] = [['100000', 1], ['20000', 1], ['10000', 3], ['5000', 5], ['1000', 10], ['500', 20], ['200', 100], ['100', 350]];
    const odds = effectiveOdds(tiers.map(([id, w]) => R(id, w, w)), 6510, 'TO_NO_REWARD');
    expect(odds.byReward).toEqual({ '100000': 0.0143, '20000': 0.0143, '10000': 0.0429, '5000': 0.0714, '1000': 0.1429, '500': 0.2857, '200': 1.4286, '100': 5 });
    expect(odds.noReward).toBe(93);
  });
  it('when no prize can go out right now the draw is "no prize" (22 Dec review); with no prize configured at all the pool is empty', () => {
    expect(buildPool([R('a', 5, 5, { available: false })], 10, 'TO_NO_REWARD')).toEqual([{ rewardId: null, weight: 15 }]);
    expect(buildPool([R('a', 5, 0)], 10, 'TO_NO_REWARD')).toEqual([{ rewardId: null, weight: 15 }]); // all stock gone
    expect(buildPool([R('a', 5, 5, { active: false })], 10, 'TO_NO_REWARD')).toEqual([]); // set-up error, not a result
    expect(buildPool([], 10, 'TO_NO_REWARD')).toEqual([]);
    expect(buildPool([R('a', 5, 0)], 10)).toEqual([]); // RENORMALIZE keeps the original rule
    expect(() => buildPool([R('a', 5, 5)], null, 'TO_NO_REWARD')).toThrow();
  });
});

describe('pickStable', () => {
  it('always returns the same line for the same reference and only lines from the list', () => {
    const list = ['a', 'b', 'c', 'd'];
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) { const ref = `N8SS-${i}`; const x = pickStable(list, ref); expect(pickStable(list, ref)).toBe(x); seen.add(x!); }
    expect([...seen].sort()).toEqual(list);
    expect(pickStable([], 'x')).toBeNull();
    expect(pickStable(null, 'x')).toBeNull();
  });
});
