import { DECISION_IDS, type CampaignConfig } from './config';
import { isConfiguredReward, type PoolReward } from '../rewards/pool';
import { hasTheme } from '@/themes/registry';

export interface ReadinessInput {
  appEnv: string;
  title: string | null; themeKey: string | null;
  startAt: Date | null; endAtExclusive: Date | null;
  rewardMode: string | null; redistribution: string | null; noRewardWeight: number | null;
  termsVersion: string | null; termsText: string | null; privacyText: string | null;
  config: CampaignConfig; rewards: PoolReward[];
}
export interface ReadinessItem { key: string; label: string; ok: boolean; detail?: string }
export interface ReadinessReport { ready: boolean; items: ReadinessItem[]; missing: string[] }

const filled = (v: unknown): boolean => v !== null && v !== undefined && !(typeof v === 'string' && v.trim() === '');

/**
 * Server-side activation gate. Mirrors every field of config/production.required.json plus the decision
 * register (D01–D10). Fail closed: anything missing, or any mock value in production, blocks ACTIVE.
 */
export function evaluateReadiness(i: ReadinessInput): ReadinessReport {
  const c = i.config;
  const items: ReadinessItem[] = [];
  const add = (key: string, label: string, ok: boolean, detail?: string) => items.push({ key, label, ok, ...(detail ? { detail } : {}) });

  add('title', 'Campaign title', filled(i.title));
  add('theme', 'Registered theme', Boolean(i.themeKey && hasTheme(i.themeKey)));
  add('startAt', 'Start date/time', i.startAt !== null);
  add('endAtExclusive', 'End date/time (exclusive)', i.endAtExclusive !== null && (i.startAt === null || i.endAtExclusive > i.startAt));
  add('timezone', 'Timezone Asia/Bangkok', (c.timezone ?? 'Asia/Bangkok') === 'Asia/Bangkok');
  add('brandLogo', 'Approved brand logo', filled(c.brandLogo) && !(i.appEnv === 'production' && /placeholder/i.test(c.brandLogo ?? '')),
    /placeholder/i.test(c.brandLogo ?? '') ? 'placeholder logo — not allowed in production' : undefined);
  // A campaign that shows no coupon line on its first screen (N8 review, 22 Dec 2026) must have a headline instead.
  add('copy', 'Approved landing copy', filled(c.copy?.tagline) && (filled(c.copy?.couponOverview) || filled(c.copy?.headline)));
  add('defaultChances', 'Chances per person (D01)', c.defaultChances !== null && c.defaultChances !== undefined);
  add('rewardMode', 'Reward mode (D02)', i.rewardMode === 'GUARANTEED' || (i.rewardMode === 'ALLOW_NO_REWARD' && (i.noRewardWeight ?? 0) > 0));
  add('redistribution', 'Redistribution policy (D04)', i.redistribution === 'RENORMALIZE' || (i.redistribution === 'TO_NO_REWARD' && i.rewardMode === 'ALLOW_NO_REWARD'));
  add('rewardConfig', 'Approved reward configuration with at least one drawable reward (D03)', i.rewards.some(isConfiguredReward) && i.rewards.some((r) => isConfiguredReward(r) && r.stockRemaining > 0) && filled(c.rewardConfigApproval));
  add('termsVersion', 'Published terms version', filled(i.termsVersion) && filled(i.termsText));
  add('privacyNotice', 'Privacy notice', filled(i.privacyText));
  add('csUrl', 'Official CS URL (D08)', filled(c.csUrl));
  add('claimPolicy', 'Claim policy / SOP', filled(c.claimPolicy));
  add('importPolicy', 'Import & duplicate policy (D05/D06)', filled(c.importPolicy));
  add('securityPolicy', 'Security decision incl. verification assurance (D09)', filled(c.securityPolicy));
  add('peakConcurrency', 'Approved peak concurrency', filled(c.peakConcurrency));
  add('retentionPolicy', 'Retention policy', filled(c.retentionPolicy));
  add('uatApproval', 'UAT sign-off', filled(c.uatApproval));
  add('approvalEvidence', 'Launch approval evidence', filled(c.approvalEvidence));
  for (const d of DECISION_IDS) add(`decision.${d}`, `Decision ${d} signed off`, filled(c.decisions?.[d]));
  const mock = c.mock === true;
  add('noMockValues', 'No mock values', !(mock && i.appEnv === 'production'),
    mock ? (i.appEnv === 'production' ? 'campaign is flagged as MOCK configuration' : 'MOCK configuration — tolerated only outside production') : undefined);

  const missing = items.filter((x) => !x.ok).map((x) => x.key);
  return { ready: missing.length === 0, items, missing };
}
