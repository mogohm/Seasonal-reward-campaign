// INTERNAL DEMO ONLY — in-memory mock of the campaign gateway with a FORCED OUTCOME control.
// It lives entirely in the browser tab of an authorised internal user: no database, no network,
// no production API. Everything here is fake and nothing is persisted. The production target never
// bundles this file (verified by scripts/verify-artifact.mjs, marker: DEMO_FORCED_OUTCOME).
import mockCampaign from '@config/campaign.mock.json';
import mockRewards from '@fixtures/rewards.mock.json';
import { msg } from '@/lib/messages';
import { cleanBrandId, normalizeMobile } from '@/lib/phone';
import { GatewayError, type CampaignGateway, type MeState, type PublicCampaign, type PublicState, type ResultView, type SealedDraw } from '@/lib/types';

export const DEMO_MARKER = 'DEMO_FORCED_OUTCOME';
export const SIMULATION_LABEL: string = mockCampaign.simulationLabel;

/** Fake people only. These identifiers do not belong to any customer. */
export const DEMO_CUSTOMERS = [
  { brandId: 'DEMO0001', mobile: '0800000001', label: 'ลูกค้าจำลอง A' },
  { brandId: 'DEMO0002', mobile: '0800000002', label: 'ลูกค้าจำลอง B' },
] as const;

export interface DemoReward { id: string; name: string; displayValue: string; conditions: string; weight: number }
export const DEMO_REWARDS: DemoReward[] = mockRewards.filter((r) => r.active && !r.locked).map(({ id, name, displayValue, conditions, weight }) => ({ id, name, displayValue, conditions, weight }));

export type Forced = 'RANDOM' | 'NO_REWARD' | string;
export interface DemoControls { forced: Forced; chances: number; state: PublicState }
export const DEFAULT_CONTROLS: DemoControls = { forced: 'RANDOM', chances: mockCampaign.defaultChances, state: 'ACTIVE' };

export function demoCampaign(state: PublicState, giftCount: number): PublicCampaign {
  return {
    slug: mockCampaign.slug, title: mockCampaign.title, state, startAt: new Date(mockCampaign.startAt).toISOString(), endAtExclusive: new Date(mockCampaign.endAtExclusive).toISOString(),
    timezone: mockCampaign.timezone, themeKey: mockCampaign.themeKey, termsVersion: mockCampaign.termsVersion,
    copy: { eyebrow: 'Christmas Rewards', tagline: 'เปิดกล่องของขวัญ รับคูปองพิเศษ!', couponOverview: 'คูปองส่วนลดพิเศษ (รายการจำลอง)', dateNote: 'วันที่จำลอง', disclosure: SIMULATION_LABEL },
    brandLogo: null, brandLogoCompact: null, hideTermsVersion: false, hideNoRewardDetails: false, giftCount, rewardsOverview: DEMO_REWARDS.map((r) => ({ name: r.name, displayValue: r.displayValue })), mock: true, verifyBy: 'BRAND_ID', logoCentered: false, collectNickname: false, claimViaCs: true, contactUrl: null,
  };
}

const rand = (n: number): number => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0]! % n; };
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const demoReference = (): string => `DEMO-${Array.from({ length: 4 }, () => ALPHABET[rand(32)]).join('')}-${Array.from({ length: 4 }, () => ALPHABET[rand(32)]).join('')}`;
const err = (code: string, status = 400) => new GatewayError(code, msg(code), status);

/** One store per studio session. Controls are read at draw time so the presenter can change the outcome between draws. */
export function createDemoGateway(initial: DemoControls): { gateway: CampaignGateway; setControls: (c: DemoControls) => void } {
  let current = initial;
  const controls = () => current;
  let accepted = false;
  let owner: { brandId: string; mobile: string } | null = null;
  let used = 0;
  let intent: string | null = null;
  const results: ResultView[] = [];
  // Mirrors production: a simulated draw stays sealed until the mystery coupon is tapped.
  const revealed = new Set<string>();
  const pending = () => results.find((r) => !r.acknowledged) ?? null;
  const seal = (r: ResultView): SealedDraw => ({ reference: r.reference, giftNo: r.giftNo, chanceNo: r.chanceNo, createdAt: r.createdAt, revealed: revealed.has(r.reference) });
  const remaining = () => Math.max(0, controls().chances - used);
  const tick = () => new Promise<void>((r) => setTimeout(r, 180)); // a little latency so loading states are visible

  const gateway: CampaignGateway = {
    async terms() {
      await tick();
      return {
        version: mockCampaign.termsVersion,
        termsText: ['ข้อความจำลองสำหรับการสาธิตภายในเท่านั้น — ไม่ใช่เงื่อนไขจริง', '1. หน้านี้เป็นภาพจำลอง ไม่มีการจัดสรรรางวัลจริง', '2. ข้อมูลลูกค้าทั้งหมดเป็นข้อมูลสมมติ', '3. ผลลัพธ์ที่แสดงไม่สามารถนำไปขอรับคูปองได้'].join('\n'),
        privacyText: 'ภาพจำลอง: ไม่มีการเก็บหรือส่งข้อมูลส่วนบุคคลใด ๆ',
      };
    },
    async acceptTerms(version) {
      await tick();
      if (version !== mockCampaign.termsVersion) throw err('TERMS_VERSION_MISMATCH', 409);
      accepted = true;
    },
    async verify(brandIdRaw, mobileRaw) {
      await tick();
      if (!accepted) throw err('TERMS_REQUIRED', 403);
      const brandId = cleanBrandId(brandIdRaw);
      const mobile = normalizeMobile(mobileRaw);
      const hit = DEMO_CUSTOMERS.find((c) => c.brandId === brandId && c.mobile === mobile);
      if (!hit) throw err('INVALID_VERIFICATION', 422);
      if (owner && owner.brandId !== hit.brandId) { used = 0; results.length = 0; revealed.clear(); intent = null; }
      owner = { brandId: hit.brandId, mobile: hit.mobile };
      return { remaining: remaining(), hasHistory: results.length > 0 };
    },
    async me(): Promise<MeState> {
      if (!owner) throw err('SESSION_EXPIRED', 401);
      const base = { remaining: remaining(), total: controls().chances, hasHistory: results.length > 0 };
      const p = pending();
      if (p) return { ...base, status: revealed.has(p.reference) ? 'RESULT_PENDING' : 'REVEAL_PENDING', intentId: null, pendingReference: p.reference };
      if (controls().state !== 'ACTIVE') return { ...base, status: 'CAMPAIGN_NOT_ACTIVE', intentId: null, pendingReference: null };
      if (remaining() <= 0) return { ...base, status: 'NO_CHANCES', intentId: null, pendingReference: null };
      intent ??= crypto.randomUUID();
      return { ...base, status: 'CAN_DRAW', intentId: intent, pendingReference: null };
    },
    async draw(intentId, giftNo) {
      await tick();
      if (!owner) throw err('SESSION_EXPIRED', 401);
      if (controls().state !== 'ACTIVE') throw err('CAMPAIGN_NOT_ACTIVE', 409);
      if (pending()) throw err('RESULT_PENDING', 409);
      if (remaining() <= 0) throw err('NO_CHANCES', 409);
      if (!intent || intentId !== intent) throw err('INTENT_STALE', 409);
      const forced = controls().forced;
      let reward: DemoReward | null = null;
      if (forced === 'RANDOM') {
        let roll = rand(DEMO_REWARDS.reduce((s, r) => s + r.weight, 0));
        reward = DEMO_REWARDS.find((r) => (roll -= r.weight) < 0) ?? DEMO_REWARDS[0] ?? null;
      } else if (forced !== 'NO_REWARD') {
        reward = DEMO_REWARDS.find((r) => r.id === forced) ?? null;
        if (!reward) throw err('POOL_UNAVAILABLE', 409); // unknown selection: nothing is deducted
      }
      used += 1;
      intent = null;
      const result: ResultView = {
        reference: demoReference(), outcome: reward ? 'COUPON' : 'NO_REWARD',
        reward: reward ? { name: reward.name, displayValue: reward.displayValue, conditions: reward.conditions, imagePath: null } : null,
        giftNo, chanceNo: used, createdAt: new Date().toISOString(), claimStatus: reward ? 'PENDING' : 'NOT_APPLICABLE', acknowledged: false,
      };
      results.push(result);
      return { draw: seal(result), remaining: remaining(), replayed: false };
    },
    async results() {
      await tick();
      if (!owner) throw err('SESSION_EXPIRED', 401);
      const all = [...results].reverse();
      return { owner, results: all.filter((r) => revealed.has(r.reference)), sealed: all.filter((r) => !revealed.has(r.reference)).map(seal), csUrl: null, remaining: remaining() };
    },
    async reveal(reference) {
      await tick();
      if (!owner) throw err('SESSION_EXPIRED', 401);
      const r = results.find((x) => x.reference === reference);
      if (!r) throw err('NOT_FOUND', 404);
      revealed.add(reference); // idempotent: the simulated outcome was fixed when the box was chosen
      return r;
    },
    async acknowledge(reference) {
      const r = results.find((x) => x.reference === reference);
      if (r && !revealed.has(reference)) throw err('REVEAL_REQUIRED', 409);
      if (r) r.acknowledged = true;
    },
    async logout() { owner = null; accepted = false; },
  };
  return { gateway, setControls: (c) => { current = c; } };
}
