// Creates a TEST copy of the N8TH Secret Santa campaign with fabricated phone numbers, so the team can click
// through the real site before launch. Refuses to run when APP_ENV=production (a MOCK campaign can never be
// active there). The test campaign has its own prizes and members: nothing in it touches the real campaign,
// its stock or the marketing sheet. It closes by itself at the real campaign's start time.
//
//   DATABASE_URL=... APP_ENV=staging SETUP_ADMIN_EMAIL=<existing admin> npm run setup:test-campaign
//
// A database that is not on this computer additionally needs ALLOW_REMOTE_SETUP=I_HAVE_APPROVAL.
import fs from 'node:fs';
import path from 'node:path';

export const TEST_SLUG = 'n8th-secret-santa-test';
const NOTE = 'TEST ONLY — NOT APPROVED';
/** Fabricated numbers 0600000001–0600000030 (not taken from any customer data). */
const TEST_PHONES = Array.from({ length: 30 }, (_, i) => `06000000${String(i + 1).padStart(2, '0')}`);

async function main() {
  const { env } = await import('../src/server/env');
  const { pool, closePool } = await import('../src/server/db/pool');
  const { createCampaign, publishTerms, updateSettings } = await import('../src/server/settings/service');
  const { createReward } = await import('../src/server/rewards/admin');
  const { previewImport, commitImport } = await import('../src/server/imports/service');
  const { campaignBySlug } = await import('../src/server/campaigns');

  if (env.appEnv === 'production') throw new Error('Refusing: a test campaign cannot run while APP_ENV=production.');
  const local = ['127.0.0.1', 'localhost', '::1'].includes(new URL(env.databaseUrl).hostname);
  if (!local && process.env.ALLOW_REMOTE_SETUP !== 'I_HAVE_APPROVAL') throw new Error('This is not a local database. Set ALLOW_REMOTE_SETUP=I_HAVE_APPROVAL after explicit approval.');
  const db = pool();
  const email = (process.env.SETUP_ADMIN_EMAIL ?? '').trim().toLowerCase();
  const a = await db.query<{ id: string; display_name: string }>(`SELECT id, display_name FROM admin_users WHERE auth_subject = $1 AND platform_admin`, [email]);
  if (!a.rowCount) throw new Error('SETUP_ADMIN_EMAIL must be an existing platform administrator (run setup:first-run first).');
  const owner = { id: a.rows[0]!.id, subject: email, displayName: a.rows[0]!.display_name, platformAdmin: true };

  const n8 = JSON.parse(fs.readFileSync(path.resolve('config/campaign.n8-secret-santa.mock.json'), 'utf8'));
  const existing = await campaignBySlug(db, TEST_SLUG);
  if (existing) {
    if (process.env.SETUP_SYNC_CONFIG === '1') {
      const cur = (existing.config ?? {}) as Record<string, unknown>;
      await updateSettings({ admin: owner, campaignId: existing.id, roles: ['OWNER', 'EXPORTER'] }, existing.config_version, {
        config: { ...cur, brandLogo: n8.brandLogo, brandLogoCompact: n8.brandLogoCompact, logoCentered: n8.logoCentered, hideTermsVersion: n8.hideTermsVersion, hideNoRewardDetails: n8.hideNoRewardDetails,
          verifyBy: n8.verifyBy, collectNickname: n8.collectNickname, copy: { ...n8.copy, disclosure: null } },
      }, 'test campaign sync: wording and display settings from the config file', 'test-campaign');
      console.log(`[test-campaign] ${TEST_SLUG} wording and display settings re-applied`);
    } else console.log(`[test-campaign] ${TEST_SLUG} already exists — left untouched`);
    await closePool();
    return;
  }
  const { id } = await createCampaign(owner, { slug: TEST_SLUG, title: `${n8.title} (ทดสอบ)`, themeKey: n8.themeKey }, 'test-campaign');
  const ctx = { admin: owner, campaignId: id, roles: ['OWNER', 'EXPORTER'] };
  await db.query(`INSERT INTO admin_grants(admin_id, campaign_id, role) VALUES ($1,$2,'EXPORTER') ON CONFLICT DO NOTHING`, [owner.id, id]);
  await publishTerms(ctx, { version: n8.termsVersion, reason: 'test campaign: same terms text as the draft campaign', termsText: (n8.terms as string[]).join('\n'), privacyText: n8.privacyTextPlaceholder }, 'test-campaign');
  // Same eight tiers, but every tier can come out from the first minute and about half of the draws win, so both
  // outcomes can be seen with a handful of test numbers. These are NOT the campaign's real rates.
  const tiers = n8.rewards as { value: string; weight: number; stock: number }[];
  for (const r of tiers) {
    await createReward(ctx, { name: 'P$', displayValue: r.value, conditions: 'บาท', weight: r.weight, stockTotal: r.stock, active: true, locked: false, visible: false,
      availableFrom: null, availableUntil: null, dailyCap: null }, 'test campaign: tier for click-through testing', 'test-campaign');
  }
  const approval = { approver: NOTE, date: 'n/a', evidence: NOTE };
  let v = (await campaignBySlug(db, TEST_SLUG))!.config_version;
  await updateSettings(ctx, v, {
    startAt: new Date(Date.now() - 3_600_000).toISOString(), endAtExclusive: n8.startAt, // closes when the real campaign starts
    rewardMode: n8.rewardMode, redistribution: n8.redistribution, noRewardWeight: tiers.reduce((s, r) => s + r.weight, 0), currentTermsVersion: n8.termsVersion,
    config: { mock: true, timezone: 'Asia/Bangkok', defaultChances: n8.defaultChances, brandLogo: n8.brandLogo, brandLogoCompact: n8.brandLogoCompact, hideTermsVersion: n8.hideTermsVersion,
      hideNoRewardDetails: n8.hideNoRewardDetails, referencePrefix: 'TEST', verifyBy: n8.verifyBy, collectNickname: n8.collectNickname, logoCentered: n8.logoCentered, claimViaCs: n8.claimViaCs, csUrl: n8.csUrl, csUrlConfirmed: n8.csUrlConfirmed,
      sheetSync: false, // test draws never go to the marketing sheet
      copy: { ...n8.copy, disclosure: null }, // the "ข้อมูลตัวอย่าง" badge at the top is the test label
      claimPolicy: NOTE, importPolicy: { sameMobileMultipleIds: 'CONFLICT', allowZeroChances: false, note: NOTE }, securityPolicy: NOTE, peakConcurrency: 1, retentionPolicy: NOTE,
      rewardConfigApproval: approval, uatApproval: approval, approvalEvidence: NOTE,
      decisions: Object.fromEntries(['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10'].map((d) => [d, approval])) },
  }, 'test campaign: click-through configuration (not the real rates)', 'test-campaign');
  const p = await previewImport(ctx, [{ filename: 'test-phones.csv', data: Buffer.from(['phone', ...TEST_PHONES].join('\n')) }], { brandId: null, mobile: 'phone' }, 'test-campaign');
  if (p.needsMapping) throw new Error('import needs mapping');
  if (!p.alreadyImported) await commitImport(ctx, p.batchId, p.previewVersion, 'test-campaign');
  v = (await campaignBySlug(db, TEST_SLUG))!.config_version;
  await updateSettings(ctx, v, { status: 'ACTIVE' }, 'test campaign: opened for click-through testing', 'test-campaign');
  console.log(`[test-campaign] ${TEST_SLUG} created and active with ${TEST_PHONES.length} fabricated numbers`);
  await closePool();
}

main().catch((e) => { console.error('[test-campaign] failed:', e.message); process.exit(1); });
