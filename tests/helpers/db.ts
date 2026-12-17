import crypto from 'node:crypto';
import { pool } from '@/server/db/pool';
import { acceptTerms } from '@/server/eligibility/terms';
import { verifyCustomer } from '@/server/eligibility/verify';
import { meState, performDraw, revealResult, type DrawHooks } from '@/server/rewards/draw';
import type { Admin, AdminCtx } from '@/server/auth/admin';

let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}${crypto.randomBytes(3).toString('hex')}`;
export const uuid = () => crypto.randomUUID();
export const idemKey = () => crypto.randomBytes(16).toString('hex');

export interface RewardSeed { name?: string; weight: number; stock: number; locked?: boolean; active?: boolean; visible?: boolean }
export interface CampaignSeed {
  rewards?: RewardSeed[]; rewardMode?: 'GUARANTEED' | 'ALLOW_NO_REWARD'; noRewardWeight?: number | null; status?: string;
  startOffsetDays?: number; endOffsetDays?: number; config?: Record<string, unknown>; themeKey?: string;
}
export interface TestCampaign { id: string; slug: string; rewardIds: string[] }

/** Creates an ACTIVE campaign straight in the DB (the activation gate itself is tested separately). */
export async function makeCampaign(seed: CampaignSeed = {}): Promise<TestCampaign> {
  const db = pool();
  const id = uuid();
  const slug = `t-${uniq()}`;
  await db.query(`INSERT INTO campaigns(id, slug, title, theme_key, status) VALUES ($1,$2,'Test','${seed.themeKey ?? 'christmas-2026'}','DRAFT')`, [id, slug]);
  await db.query(`INSERT INTO terms_versions(campaign_id, version, terms_text, privacy_text) VALUES ($1,'V1','test terms','test privacy')`, [id]);
  const mode = seed.rewardMode ?? 'GUARANTEED';
  await db.query(
    `UPDATE campaigns SET start_at = now() + make_interval(days => $2), end_at_exclusive = now() + make_interval(days => $3), current_terms_version = 'V1',
            reward_mode = $4, redistribution = 'RENORMALIZE', no_reward_weight = $5, approved_at = now(), approved_by = 'test', config = $6, status = $7 WHERE id = $1`,
    [id, seed.startOffsetDays ?? -1, seed.endOffsetDays ?? 30, mode, mode === 'ALLOW_NO_REWARD' ? (seed.noRewardWeight ?? 50) : null,
      JSON.stringify(seed.config ?? { mock: true, defaultChances: 1 }), seed.status ?? 'ACTIVE']);
  const rewardIds: string[] = [];
  for (const [i, r] of (seed.rewards ?? [{ weight: 1, stock: 100 }]).entries()) {
    const rid = uuid();
    rewardIds.push(rid);
    await db.query(
      `INSERT INTO rewards(id, campaign_id, name, display_value, conditions, weight, stock_total, stock_remaining, locked, active, visible)
       VALUES ($1,$2,$3,$4,'test conditions',$5,$6,$6,$7,$8,$9)`,
      [rid, id, r.name ?? `Reward ${String.fromCharCode(65 + i)}`, `Value ${String.fromCharCode(65 + i)}`, r.weight, r.stock, r.locked ?? false, r.active ?? true, r.visible ?? true]);
  }
  return { id, slug, rewardIds };
}

export interface TestCustomer { id: string; brandId: string; mobile: string }
let phoneSeq = Math.floor(Math.random() * 9_000_000);
export async function makeCustomer(c: TestCampaign, chances = 1, over: Partial<{ brandId: string; mobile: string; status: string }> = {}): Promise<TestCustomer> {
  const id = uuid();
  const brandId = over.brandId ?? `T${uniq()}`;
  const mobile = over.mobile ?? `08${String(10_000_000 + (phoneSeq++ % 89_999_999)).padStart(8, '0')}`;
  await pool().query(`INSERT INTO customers(id, brand_id, normalized_mobile, source) VALUES ($1,$2,$3,'test')`, [id, brandId, mobile]);
  await pool().query(`INSERT INTO eligibilities(campaign_id, customer_id, total_chances, status) VALUES ($1,$2,$3,$4)`, [c.id, id, chances, over.status ?? 'ELIGIBLE']);
  return { id, brandId, mobile };
}

/** Terms acceptance + verification through the real services; returns the verified session token. */
export async function signIn(c: TestCampaign, cust: TestCustomer, version = 'V1'): Promise<string> {
  const t = await acceptTerms(c.slug, null, version);
  const v = await verifyCustomer(c.slug, t.newToken, cust.brandId, cust.mobile, `ip-${uniq()}`);
  return v.token;
}

/** Draw only: the committed draw stays sealed (coupon not tapped yet). */
export async function drawSealed(c: TestCampaign, cust: TestCustomer, hooks?: DrawHooks, key = idemKey()) {
  const me = await meState(c.id, cust.id);
  if (!me.intentId) throw new Error(`no intent: ${me.status}`);
  const out = await performDraw({ campaignId: c.id, customerId: cust.id, intentId: me.intentId, idempotencyKey: key, giftNo: 1 }, hooks);
  return { ...out, intentId: me.intentId, key };
}

/** Draw and tap the mystery coupon: the full customer action up to the visible result. */
export async function drawOnce(c: TestCampaign, cust: TestCustomer, hooks?: DrawHooks, key = idemKey()) {
  const out = await drawSealed(c, cust, hooks, key);
  const result = await revealResult(pool(), c.id, cust.id, out.draw.reference);
  if (!result) throw new Error('reveal failed');
  return { ...out, result };
}

export async function makeAdmin(c: TestCampaign, roles: string[], platformAdmin = false): Promise<AdminCtx> {
  const admin: Admin = { id: uuid(), subject: `admin-${uniq()}@test.local`, displayName: 'Test', platformAdmin };
  await pool().query(`INSERT INTO admin_users(id, auth_subject, display_name, platform_admin) VALUES ($1,$2,$3,$4)`, [admin.id, admin.subject, admin.displayName, platformAdmin]);
  for (const r of roles) await pool().query(`INSERT INTO admin_grants(admin_id, campaign_id, role) VALUES ($1,$2,$3)`, [admin.id, c.id, r]);
  return { admin, campaignId: c.id, roles };
}

export async function snapshot(c: TestCampaign) {
  const db = pool();
  const rewards = await db.query<{ id: string; stock_total: number; stock_remaining: number }>(`SELECT id, stock_total, stock_remaining FROM rewards WHERE campaign_id = $1 ORDER BY created_at, id`, [c.id]);
  const draws = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM draws WHERE campaign_id = $1`, [c.id]);
  const used = await db.query<{ n: number }>(`SELECT COALESCE(sum(used_chances),0)::int AS n FROM eligibilities WHERE campaign_id = $1`, [c.id]);
  const audits = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_events WHERE campaign_id = $1 AND action = 'DRAW_COMMITTED'`, [c.id]);
  return { stock: Object.fromEntries(rewards.rows.map((r) => [r.id, r.stock_remaining])), issued: rewards.rows.reduce((n, r) => n + r.stock_total - r.stock_remaining, 0),
    draws: draws.rows[0]!.n, used: used.rows[0]!.n, drawAudits: audits.rows[0]!.n };
}

export const errCode = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'NO_ERROR'; } catch (e) { return (e as { code?: string }).code ?? `THROWN:${(e as Error).message}`; }
};
