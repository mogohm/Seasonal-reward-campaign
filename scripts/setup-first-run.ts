// First-time set-up of a freshly migrated database (for example the one behind a deployed site).
// Creates ONE administrator and the N8TH Secret Santa campaign as a DRAFT taken from
// config/campaign.n8-secret-santa.mock.json. It does NOT create customers, does NOT record any approval and
// does NOT activate anything: the campaign stays closed until an approver completes Settings → readiness in the
// back office. Running it again changes nothing that already exists.
//
//   DATABASE_URL=...  SETUP_ADMIN_EMAIL=...  SETUP_ADMIN_PASSWORD=...  npm run setup:first-run
//
// A database that is not on this computer additionally needs ALLOW_REMOTE_SETUP=I_HAVE_APPROVAL.
// The password is never printed or written to a file.
import { isDeepStrictEqual } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

async function main() {
  const { env } = await import('../src/server/env');
  const { pool, closePool } = await import('../src/server/db/pool');
  const { hashPassword, newId } = await import('../src/server/crypto');
  const { createCampaign, publishTerms, updateSettings } = await import('../src/server/settings/service');
  const { createReward } = await import('../src/server/rewards/admin');
  const { campaignBySlug } = await import('../src/server/campaigns');

  const local = ['127.0.0.1', 'localhost', '::1'].includes(new URL(env.databaseUrl).hostname);
  if (!local && process.env.ALLOW_REMOTE_SETUP !== 'I_HAVE_APPROVAL') throw new Error('This is not a local database. Set ALLOW_REMOTE_SETUP=I_HAVE_APPROVAL after explicit approval.');
  const email = (process.env.SETUP_ADMIN_EMAIL ?? '').trim().toLowerCase();
  const password = process.env.SETUP_ADMIN_PASSWORD ?? '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('SETUP_ADMIN_EMAIL must be an e-mail address.');
  const db = pool();

  // --- the first administrator ---
  const ex = await db.query<{ id: string; display_name: string; platform_admin: boolean }>(`SELECT id, display_name, platform_admin FROM admin_users WHERE auth_subject = $1`, [email]);
  let adminId = ex.rows[0]?.id;
  if (adminId) console.log('[setup] administrator already exists — password left unchanged');
  else {
    if (password.length < 12) throw new Error('SETUP_ADMIN_PASSWORD must be at least 12 characters.');
    adminId = newId();
    await db.query(`INSERT INTO admin_users(id, auth_subject, display_name, platform_admin) VALUES ($1,$2,$3,true)`, [adminId, email, process.env.SETUP_ADMIN_NAME?.trim() || 'Administrator']);
    await db.query(`INSERT INTO admin_credentials(admin_id, password_hash) VALUES ($1,$2)`, [adminId, await hashPassword(password)]);
    console.log('[setup] administrator created');
  }
  const owner = { id: adminId, subject: email, displayName: ex.rows[0]?.display_name ?? 'Administrator', platformAdmin: true };
  if (ex.rows[0] && !ex.rows[0].platform_admin) throw new Error('That account exists but is not a platform administrator.');

  // --- the campaign, as a draft ---
  const n8 = JSON.parse(fs.readFileSync(path.resolve('config/campaign.n8-secret-santa.mock.json'), 'utf8'));
  const existing = await campaignBySlug(db, n8.slug);
  if (existing) {
    if (process.env.SETUP_SYNC_CONFIG === '1') {
      // Re-applies wording and display settings from the config file (versioned and audited). Dates, prizes, members, approvals and status are not touched.
      const cur = (existing.config ?? {}) as Record<string, unknown>;
      const copyNow = (cur.copy ?? {}) as Record<string, unknown>;
      const next = { ...cur, brandLogo: n8.brandLogo, brandLogoCompact: n8.brandLogoCompact, logoCentered: n8.logoCentered, hideTermsVersion: n8.hideTermsVersion, hideNoRewardDetails: n8.hideNoRewardDetails,
        verifyBy: n8.verifyBy, collectNickname: n8.collectNickname, copy: { ...n8.copy, disclosure: copyNow.disclosure ?? null } };
      // Nothing to change → no new settings version and no audit entry on every deploy.
      if (isDeepStrictEqual(JSON.parse(JSON.stringify(next)), JSON.parse(JSON.stringify(cur)))) console.log(`[setup] campaign ${n8.slug} wording and display settings already up to date`);
      else {
        await updateSettings({ admin: owner, campaignId: existing.id, roles: ['OWNER', 'EXPORTER'] }, existing.config_version, { config: next }, 'set-up sync: wording and display settings from the config file', 'setup');
        console.log(`[setup] campaign ${n8.slug} wording and display settings re-applied`);
      }
    } else console.log(`[setup] campaign ${n8.slug} already exists — left untouched`);
    await closePool();
    return;
  }
  const { id } = await createCampaign(owner, { slug: n8.slug, title: n8.title, themeKey: n8.themeKey }, 'setup');
  const ctx = { admin: owner, campaignId: id, roles: ['OWNER', 'EXPORTER'] };
  await db.query(`INSERT INTO admin_grants(admin_id, campaign_id, role) VALUES ($1,$2,'EXPORTER') ON CONFLICT DO NOTHING`, [adminId, id]);
  await publishTerms(ctx, { version: n8.termsVersion, reason: 'first-time set-up: terms text from the marketing review, not yet approved', termsText: (n8.terms as string[]).join('\n'), privacyText: n8.privacyTextPlaceholder }, 'setup');
  for (const r of n8.rewards as { value: string; weight: number; stock: number; availableFrom: string | null; dailyCap: number | null }[]) {
    // visible:false — the prize table is never shown to customers.
    await createReward(ctx, { name: 'P$', displayValue: r.value, conditions: 'บาท', weight: r.weight, stockTotal: r.stock, active: true, locked: false, visible: false,
      availableFrom: r.availableFrom, availableUntil: null, dailyCap: r.dailyCap }, 'first-time set-up: reward tier from the marketing brief (not yet approved)', 'setup');
  }
  const v = (await campaignBySlug(db, n8.slug))!.config_version;
  await updateSettings(ctx, v, {
    startAt: n8.startAt, endAtExclusive: n8.endAtExclusive, rewardMode: n8.rewardMode, redistribution: n8.redistribution, noRewardWeight: n8.noRewardWeight, currentTermsVersion: n8.termsVersion,
    // mock:true marks every value as "from the brief, not approved". Policies, approvals and decisions are deliberately left empty.
    config: { mock: true, timezone: 'Asia/Bangkok', defaultChances: n8.defaultChances, brandLogo: n8.brandLogo, brandLogoCompact: n8.brandLogoCompact, hideTermsVersion: n8.hideTermsVersion,
      hideNoRewardDetails: n8.hideNoRewardDetails, referencePrefix: n8.referencePrefix, verifyBy: n8.verifyBy, collectNickname: n8.collectNickname, logoCentered: n8.logoCentered, claimViaCs: n8.claimViaCs, csUrl: n8.csUrl, csUrlConfirmed: n8.csUrlConfirmed,
      sheetSync: n8.sheetSync, copy: { ...n8.copy, disclosure: null } },
  }, 'first-time set-up: values from the marketing brief, not yet approved', 'setup');
  console.log(`[setup] campaign ${n8.slug} created as DRAFT (no members, no approvals, not active)`);
  await closePool();
}

main().catch((e) => { console.error('[setup] failed:', e.message); process.exit(1); });
