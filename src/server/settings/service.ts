import 'server-only';
import { pool, withTx, type Db } from '../db/pool';
import { newId } from '../crypto';
import { env } from '../env';
import { ApiError, fail } from '../errors';
import { campaignById, type CampaignRow } from '../campaigns';
import { writeAudit } from '../audit/audit';
import { has, type Admin, type AdminCtx } from '../auth/admin';
import { configSchema, parseConfig, type CampaignConfig } from './config';
import { evaluateReadiness, type ReadinessReport } from './readiness';
import { hasTheme, themeKeys } from '@/themes/registry';

export async function readinessFor(db: Db, c: CampaignRow, cfg: CampaignConfig = parseConfig(c.config)): Promise<ReadinessReport> {
  const t = c.current_terms_version
    ? (await db.query<{ terms_text: string; privacy_text: string }>(`SELECT terms_text, privacy_text FROM terms_versions WHERE campaign_id = $1 AND version = $2`, [c.id, c.current_terms_version])).rows[0]
    : undefined;
  const r = await db.query<{ id: string; weight: number; stock_remaining: number; locked: boolean; active: boolean }>(`SELECT id, weight, stock_remaining, locked, active FROM rewards WHERE campaign_id = $1`, [c.id]);
  return evaluateReadiness({
    appEnv: env.appEnv, title: c.title, themeKey: c.theme_key, startAt: c.start_at, endAtExclusive: c.end_at_exclusive,
    rewardMode: c.reward_mode, redistribution: c.redistribution, noRewardWeight: c.no_reward_weight,
    termsVersion: c.current_terms_version, termsText: t?.terms_text ?? null, privacyText: t?.privacy_text ?? null, config: cfg,
    rewards: r.rows.map((x) => ({ id: x.id, weight: x.weight, stockRemaining: x.stock_remaining, locked: x.locked, active: x.active })),
  });
}

export async function getSettings(campaignId: string) {
  const c = await campaignById(pool(), campaignId);
  if (!c) throw fail(404, 'NOT_FOUND');
  const terms = await pool().query(`SELECT version, terms_text AS "termsText", privacy_text AS "privacyText", published_at AS "publishedAt" FROM terms_versions WHERE campaign_id = $1 ORDER BY published_at DESC`, [campaignId]);
  const cfg = parseConfig(c.config);
  return {
    id: c.id, slug: c.slug, title: c.title, themeKey: c.theme_key, status: c.status, startAt: c.start_at, endAtExclusive: c.end_at_exclusive,
    currentTermsVersion: c.current_terms_version, rewardMode: c.reward_mode, redistribution: c.redistribution, noRewardWeight: c.no_reward_weight,
    configVersion: c.config_version, approvedAt: c.approved_at, approvedBy: c.approved_by, config: cfg, terms: terms.rows, themes: themeKeys(),
    environment: env.appEnv, readiness: await readinessFor(pool(), c, cfg),
  };
}

export interface SettingsChanges {
  title?: string; themeKey?: string; startAt?: string | null; endAtExclusive?: string | null;
  rewardMode?: 'GUARANTEED' | 'ALLOW_NO_REWARD' | null; redistribution?: 'RENORMALIZE' | 'TO_NO_REWARD' | null; noRewardWeight?: number | null;
  currentTermsVersion?: string | null; status?: CampaignRow['status']; config?: Record<string, unknown>;
}

function mergeConfig(cur: CampaignConfig, patch: Record<string, unknown>): CampaignConfig {
  const next: Record<string, unknown> = { ...cur };
  for (const [k, v] of Object.entries(patch)) {
    if ((k === 'copy' || k === 'decisions') && v && typeof v === 'object') next[k] = { ...((cur as Record<string, unknown>)[k] as object | undefined), ...(v as object) };
    else next[k] = v;
  }
  const parsed = configSchema.safeParse(next);
  if (!parsed.success) throw new ApiError(422, 'VALIDATION', 'Invalid configuration.', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  return parsed.data;
}

/**
 * Versioned settings update. ACTIVE is only reachable through the server-side readiness gate; a campaign that is
 * already ACTIVE cannot be edited into a non-ready state either.
 */
export async function updateSettings(ctx: AdminCtx, expectedVersion: number, changes: SettingsChanges, reason: string, requestId: string) {
  return withTx(async (tx) => {
    const c = await campaignById(tx, ctx.campaignId, true);
    if (!c) throw fail(404, 'NOT_FOUND');
    if (c.config_version !== expectedVersion) throw new ApiError(409, 'VERSION_CONFLICT', 'Settings were changed by someone else. Reload and try again.', { currentVersion: c.config_version });
    const nextStatus = changes.status ?? c.status;
    // Operation may only edit drafts; anything touching a non-draft campaign or its status needs the publish permission.
    if ((c.status !== 'DRAFT' || nextStatus !== 'DRAFT') && !has(ctx, 'settings.publish')) throw new ApiError(403, 'FORBIDDEN', 'Only an owner can change a published campaign or its status.');
    if (changes.themeKey !== undefined && !hasTheme(changes.themeKey)) throw new ApiError(422, 'VALIDATION', 'Unknown theme.');
    if (changes.currentTermsVersion) {
      const t = await tx.query(`SELECT 1 FROM terms_versions WHERE campaign_id = $1 AND version = $2`, [c.id, changes.currentTermsVersion]);
      if (!t.rowCount) throw new ApiError(422, 'VALIDATION', 'Terms version is not published.');
    }
    const cfg = changes.config ? mergeConfig(parseConfig(c.config), changes.config) : parseConfig(c.config);
    const pick = <K extends keyof SettingsChanges, V>(k: K, cur: V): V => (changes[k] === undefined ? cur : (changes[k] as unknown as V));
    const next: CampaignRow = {
      ...c, title: pick('title', c.title), theme_key: pick('themeKey', c.theme_key),
      start_at: changes.startAt === undefined ? c.start_at : changes.startAt ? new Date(changes.startAt) : null,
      end_at_exclusive: changes.endAtExclusive === undefined ? c.end_at_exclusive : changes.endAtExclusive ? new Date(changes.endAtExclusive) : null,
      reward_mode: pick('rewardMode', c.reward_mode), redistribution: pick('redistribution', c.redistribution), no_reward_weight: pick('noRewardWeight', c.no_reward_weight),
      current_terms_version: pick('currentTermsVersion', c.current_terms_version), status: nextStatus, config: cfg,
    };
    if (next.start_at && next.end_at_exclusive && next.end_at_exclusive <= next.start_at) throw new ApiError(422, 'VALIDATION', 'End must be after start.');
    if (next.redistribution === 'TO_NO_REWARD' && next.reward_mode !== 'ALLOW_NO_REWARD') throw new ApiError(422, 'VALIDATION', 'Moving unavailable prizes to "no reward" needs the no-reward mode.');
    if (next.reward_mode === 'ALLOW_NO_REWARD' && !((next.no_reward_weight ?? 0) > 0)) throw new ApiError(422, 'VALIDATION', 'No-reward mode needs an explicit positive no-reward weight.');

    const activating = nextStatus === 'ACTIVE' && c.status !== 'ACTIVE';
    if (nextStatus === 'ACTIVE') {
      const report = await readinessFor(tx, next, cfg);
      if (!report.ready) {
        throw new ApiError(422, 'ACTIVATION_BLOCKED', 'Activation refused: required approved settings are missing.', { missing: report.missing });
      }
    }
    await tx.query(
      `UPDATE campaigns SET title=$2, theme_key=$3, start_at=$4, end_at_exclusive=$5, reward_mode=$6, redistribution=$7, no_reward_weight=$8, current_terms_version=$9,
              status=$10, config=$11, config_version = config_version + 1,
              approved_at = CASE WHEN $12 THEN now() ELSE approved_at END, approved_by = CASE WHEN $12 THEN $13 ELSE approved_by END
       WHERE id = $1`,
      [c.id, next.title, next.theme_key, next.start_at, next.end_at_exclusive, next.reward_mode, next.redistribution, next.no_reward_weight, next.current_terms_version,
        next.status, JSON.stringify(cfg), activating, ctx.admin.subject]);
    const changed = Object.keys(changes).filter((k) => k !== 'config');
    await writeAudit(tx, { campaignId: c.id, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: activating ? 'CAMPAIGN_ACTIVATED' : changes.status && changes.status !== c.status ? 'CAMPAIGN_STATUS_CHANGED' : 'SETTINGS_UPDATED',
      entityType: 'campaign', entityId: c.id,
      changes: { fields: changed, configKeys: Object.keys(changes.config ?? {}), status: { from: c.status, to: next.status }, version: c.config_version + 1, values: { ...changes, config: changes.config } }, reason });
    return { configVersion: c.config_version + 1, status: next.status };
  });
}

/** Published terms are immutable (also enforced by a DB trigger); a change means a new version. */
export async function publishTerms(ctx: AdminCtx, input: { version: string; termsText: string; privacyText: string; reason: string }, requestId: string) {
  return withTx(async (tx) => {
    const c = await campaignById(tx, ctx.campaignId, true);
    if (!c) throw fail(404, 'NOT_FOUND');
    const dup = await tx.query(`SELECT 1 FROM terms_versions WHERE campaign_id = $1 AND version = $2`, [c.id, input.version]);
    if (dup.rowCount) throw new ApiError(409, 'CONFLICT', 'This terms version already exists and cannot be modified. Publish a new version.');
    await tx.query(`INSERT INTO terms_versions(campaign_id, version, terms_text, privacy_text, published_by) VALUES ($1,$2,$3,$4,$5)`, [c.id, input.version, input.termsText, input.privacyText, ctx.admin.id]);
    await writeAudit(tx, { campaignId: c.id, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: 'TERMS_PUBLISHED', entityType: 'terms_version', entityId: input.version,
      changes: { termsLength: input.termsText.length, privacyLength: input.privacyText.length }, reason: input.reason });
    return { version: input.version };
  });
}

export async function createCampaign(admin: Admin, input: { slug: string; title: string; themeKey: string }, requestId: string) {
  if (!admin.platformAdmin) throw new ApiError(403, 'FORBIDDEN', 'Only a platform admin can create campaigns.');
  if (!hasTheme(input.themeKey)) throw new ApiError(422, 'VALIDATION', 'Unknown theme.');
  return withTx(async (tx) => {
    const dup = await tx.query(`SELECT 1 FROM campaigns WHERE slug = $1`, [input.slug]);
    if (dup.rowCount) throw new ApiError(409, 'CONFLICT', 'Slug already in use.');
    const id = newId();
    // New campaigns are always DRAFT with no business values: nothing is defaulted.
    await tx.query(`INSERT INTO campaigns(id, slug, title, theme_key, status) VALUES ($1,$2,$3,$4,'DRAFT')`, [id, input.slug, input.title, input.themeKey]);
    await tx.query(`INSERT INTO admin_grants(admin_id, campaign_id, role) VALUES ($1,$2,'OWNER')`, [admin.id, id]);
    await writeAudit(tx, { campaignId: id, adminId: admin.id, roles: ['OWNER'], requestId, action: 'CAMPAIGN_CREATED', entityType: 'campaign', entityId: id, changes: { slug: input.slug, themeKey: input.themeKey } });
    return { id };
  });
}
