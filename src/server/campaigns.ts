import 'server-only';
import type { Db } from './db/pool';
import { pool } from './db/pool';
import { env } from './env';
import { fail } from './errors';
import { parseConfig, type CampaignConfig } from './settings/config';
import { getTheme, hasTheme } from '@/themes/registry';
import type { PublicCampaign, PublicState } from '@/lib/types';

export interface CampaignRow {
  id: string; slug: string; title: string; theme_key: string;
  status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'ENDED' | 'MAINTENANCE';
  start_at: Date | null; end_at_exclusive: Date | null; current_terms_version: string | null;
  reward_mode: 'GUARANTEED' | 'ALLOW_NO_REWARD' | null; redistribution: 'RENORMALIZE' | 'TO_NO_REWARD' | null;
  no_reward_weight: number | null; config: unknown; config_version: number;
  approved_at: Date | null; approved_by: string | null; db_now: Date;
}

const SELECT = `SELECT c.*, now() AS db_now FROM campaigns c`;

export async function campaignBySlug(db: Db, slug: string, lock = false): Promise<CampaignRow | null> {
  if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(slug)) return null;
  const r = await db.query<CampaignRow>(`${SELECT} WHERE c.slug = $1 ${lock ? 'FOR UPDATE' : ''}`, [slug]);
  return r.rows[0] ?? null;
}
export async function campaignById(db: Db, id: string, lock = false): Promise<CampaignRow | null> {
  const r = await db.query<CampaignRow>(`${SELECT} WHERE c.id = $1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
  return r.rows[0] ?? null;
}

/** Whether the public may see this campaign at all. Drafts and (in production) mock-configured campaigns are hidden: fail closed. */
export function isPubliclyVisible(c: CampaignRow, cfg: CampaignConfig = parseConfig(c.config)): boolean {
  if (c.status === 'DRAFT') return false;
  if (env.isProduction && cfg.mock === true) return false;
  return true;
}

/** Public state derived from status and the DATABASE clock (never the client or app-server clock). */
export function publicState(c: CampaignRow): PublicState {
  if (c.status === 'MAINTENANCE' || c.status === 'PAUSED') return 'MAINTENANCE';
  if (c.status === 'ENDED') return 'ENDED';
  if (!c.start_at || !c.end_at_exclusive) return 'MAINTENANCE';
  if (c.db_now < c.start_at) return 'COMING_SOON';
  if (c.db_now >= c.end_at_exclusive) return 'ENDED';
  return 'ACTIVE';
}

export const acceptsDraws = (c: CampaignRow): boolean => c.status === 'ACTIVE' && isPubliclyVisible(c) && publicState(c) === 'ACTIVE';

export async function requirePublicCampaign(db: Db, slug: string, lock = false): Promise<CampaignRow> {
  const c = await campaignBySlug(db, slug, lock);
  if (!c || !isPubliclyVisible(c)) throw fail(404, 'NOT_FOUND');
  return c;
}

export async function publicCampaignView(slug: string): Promise<PublicCampaign | null> {
  const c = await campaignBySlug(pool(), slug);
  if (!c) return null;
  const cfg = parseConfig(c.config);
  if (!isPubliclyVisible(c, cfg)) return null;
  const theme = getTheme(hasTheme(c.theme_key) ? c.theme_key : 'christmas-2026');
  const rewards = await pool().query<{ name: string; display_value: string }>(
    `SELECT name, display_value FROM rewards WHERE campaign_id = $1 AND visible AND active ORDER BY created_at, id`, [c.id]);
  return {
    slug: c.slug, title: c.title, state: publicState(c),
    startAt: c.start_at?.toISOString() ?? null, endAtExclusive: c.end_at_exclusive?.toISOString() ?? null,
    timezone: cfg.timezone ?? 'Asia/Bangkok', themeKey: theme.key, termsVersion: c.current_terms_version,
    copy: cfg.copy ?? {}, brandLogo: cfg.brandLogo ?? null, brandLogoCompact: cfg.brandLogoCompact ?? null,
    hideTermsVersion: cfg.hideTermsVersion === true, hideNoRewardDetails: cfg.hideNoRewardDetails === true, giftCount: cfg.giftCount ?? theme.giftCount,
    rewardsOverview: rewards.rows.map((r) => ({ name: r.name, displayValue: r.display_value })),
    mock: cfg.mock === true, verifyBy: cfg.verifyBy ?? 'BRAND_ID', logoCentered: cfg.logoCentered === true, collectNickname: cfg.verifyBy === 'PHONE' && cfg.collectNickname === true, claimViaCs: cfg.claimViaCs !== false,
    // A mock campaign's placeholder link is never offered as a real link; a confirmed one is.
    contactUrl: cfg.csUrl && (cfg.mock !== true || cfg.csUrlConfirmed === true) ? cfg.csUrl : null,
  };
}
