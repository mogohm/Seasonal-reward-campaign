// LOCAL/TEST ONLY synthetic seed. Goes through the same services as the admin UI (including the activation gate).
// Never run against production: it creates MOCK configuration and fake customers.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

for (const f of ['.env.local', '.env']) { const p = path.resolve(f); if (fs.existsSync(p)) { try { process.loadEnvFile(p); } catch { /* ignore */ } } }

const MOCK_NOTE = 'MOCK — NOT APPROVED';

async function main() {
  const { env } = await import('../src/server/env');
  const { pool, closePool } = await import('../src/server/db/pool');
  const { hashPassword, newId } = await import('../src/server/crypto');
  const { createCampaign, publishTerms, updateSettings } = await import('../src/server/settings/service');
  const { createReward, listRewards, updateReward } = await import('../src/server/rewards/admin');
  const { previewImport, commitImport } = await import('../src/server/imports/service');
  const { campaignBySlug } = await import('../src/server/campaigns');

  const host = new URL(env.databaseUrl).hostname;
  if (env.appEnv === 'production' || env.appEnv === 'staging' || !['127.0.0.1', 'localhost', '::1'].includes(host)) {
    throw new Error('Refusing to seed: mock data is only allowed on a local/test database.');
  }
  const db = pool();
  const e2e = process.env.SEED_E2E === '1';

  // --- synthetic admin accounts (one per role). Passwords are generated, never committed. ---
  const accounts: [string, string, string[], boolean][] = [
    ['owner@local.test', 'Local Owner', ['OWNER', 'EXPORTER'], true],
    ['operation@local.test', 'Local Operation', ['OPERATION'], false],
    ['cs@local.test', 'Local CS', ['CS'], false],
    ['auditor@local.test', 'Local Auditor', ['AUDITOR'], false],
    ['cs-exporter@local.test', 'Local CS + Exporter', ['CS', 'EXPORTER'], false],
  ];
  const password = process.env.SEED_ADMIN_PASSWORD ?? crypto.randomBytes(12).toString('base64url');
  const ids: Record<string, string> = {};
  for (const [subject, name, , platform] of accounts) {
    const ex = await db.query<{ id: string }>(`SELECT id FROM admin_users WHERE auth_subject = $1`, [subject]);
    const id = ex.rows[0]?.id ?? newId();
    if (!ex.rowCount) await db.query(`INSERT INTO admin_users(id, auth_subject, display_name, platform_admin) VALUES ($1,$2,$3,$4)`, [id, subject, name, platform]);
    await db.query(`INSERT INTO admin_credentials(admin_id, password_hash) VALUES ($1,$2) ON CONFLICT (admin_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = now()`, [id, await hashPassword(password)]);
    ids[subject] = id;
  }
  const owner = { id: ids['owner@local.test']!, subject: 'owner@local.test', displayName: 'Local Owner', platformAdmin: true };

  const read = (f: string) => fs.readFileSync(path.resolve(f));
  const mock = JSON.parse(read('config/campaign.mock.json').toString('utf8'));
  const rewards = JSON.parse(read('fixtures/rewards.mock.json').toString('utf8')) as { name: string; displayValue: string; conditions: string; weight: number; stockTotal: number; active: boolean; locked: boolean; visible: boolean }[];

  async function seedCampaign(slug: string, title: string, window: { startAt: string; endAtExclusive: string }, opts: { customers?: Buffer; customersName?: string; finalStatus?: string } = {}) {
    if (await campaignBySlug(db, slug)) { console.log(`[seed] campaign ${slug} already exists — left untouched`); return; }
    const { id } = await createCampaign(owner, { slug, title, themeKey: mock.themeKey }, 'seed');
    const ctx = { admin: owner, campaignId: id, roles: ['OWNER', 'EXPORTER'] };
    for (const [subject, , roles] of accounts) {
      if (subject === owner.subject) { await db.query(`INSERT INTO admin_grants(admin_id, campaign_id, role) VALUES ($1,$2,'EXPORTER') ON CONFLICT DO NOTHING`, [owner.id, id]); continue; }
      for (const role of roles) await db.query(`INSERT INTO admin_grants(admin_id, campaign_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [ids[subject], id, role]);
    }
    await publishTerms(ctx, {
      version: mock.termsVersion, reason: 'seed: demonstration text',
      termsText: ['ข้อความตัวอย่างสำหรับการพัฒนาเท่านั้น — ยังไม่ใช่เงื่อนไขจริง (รออนุมัติ D10)', '1. กิจกรรมนี้สำหรับลูกค้าที่มี Brand ID และเบอร์โทรศัพท์ที่ลงทะเบียนตรงกัน', '2. จำนวนสิทธิ์เป็นไปตามที่กิจกรรมกำหนด โดยหนึ่งสิทธิ์เลือกได้หนึ่งกล่อง',
        '3. ของรางวัลเป็นคูปองตามรายการและเงื่อนไขที่ระบุในกิจกรรม', '4. ผู้ได้รับรางวัลติดต่อเจ้าหน้าที่ผ่านช่องทางทางการพร้อม Reference ID เพื่อยืนยันผลจากระบบ', '5. บริษัทขอสงวนสิทธิ์ตามเงื่อนไขฉบับที่ได้รับอนุมัติ'].join('\n'),
      privacyText: 'ตัวอย่าง: ข้อมูล Brand ID และเบอร์โทรศัพท์ใช้เพื่อยืนยันสิทธิ์และตรวจสอบการรับรางวัลเท่านั้น (ประกาศความเป็นส่วนตัวฉบับจริงรออนุมัติ)',
    }, 'seed');
    for (const r of rewards) await createReward(ctx, { name: r.name, displayValue: r.displayValue, conditions: r.conditions, weight: r.weight, stockTotal: r.stockTotal, active: r.active, locked: r.locked, visible: r.visible }, 'seed: synthetic reward', 'seed');
    const approval = { approver: MOCK_NOTE, date: 'n/a', evidence: MOCK_NOTE };
    let v = (await campaignBySlug(db, slug))!.config_version;
    await updateSettings(ctx, v, {
      startAt: window.startAt, endAtExclusive: window.endAtExclusive, rewardMode: mock.rewardMode, redistribution: mock.redistribution, currentTermsVersion: mock.termsVersion,
      config: {
        mock: true, timezone: 'Asia/Bangkok', defaultChances: mock.defaultChances, brandLogo: '/themes/christmas-v4/brand-placeholder.svg', referencePrefix: 'MOCK',
        copy: { eyebrow: 'Christmas Rewards', tagline: 'เปิดกล่องของขวัญ รับคูปองพิเศษ!', couponOverview: 'คูปองส่วนลดพิเศษ (รายการตัวอย่าง รอยืนยัน)', dateNote: 'วันที่ตัวอย่าง', disclosure: mock.simulationLabel,
          claimInstruction: 'กรุณาแคปภาพหน้าจอนี้ และส่งให้แอดมินช่องทางทางการเพื่อรับคูปอง', resultNotice: 'เจ้าหน้าที่จะตรวจสอบ Reference ID จากระบบก่อนมอบสิทธิ์', privacyHint: 'ข้อมูลของคุณใช้เพื่อยืนยันสิทธิ์ในการร่วมกิจกรรมเท่านั้น' },
        csUrl: 'https://cs.example.invalid/mock', claimPolicy: MOCK_NOTE, importPolicy: { sameMobileMultipleIds: 'CONFLICT', allowZeroChances: false, note: MOCK_NOTE },
        securityPolicy: MOCK_NOTE, peakConcurrency: 1, retentionPolicy: MOCK_NOTE, rewardConfigApproval: approval, uatApproval: approval, approvalEvidence: MOCK_NOTE,
        decisions: Object.fromEntries(['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10'].map((d) => [d, approval])),
      },
    }, 'seed: MOCK configuration', 'seed');
    if (opts.customers) {
      const p = await previewImport(ctx, [{ filename: opts.customersName ?? 'customers.csv', data: opts.customers }], null, 'seed');
      if (p.needsMapping) throw new Error('seed import needs mapping');
      if (!p.alreadyImported) await commitImport(ctx, p.batchId, p.previewVersion, 'seed');
    }
    v = (await campaignBySlug(db, slug))!.config_version;
    // Activation goes through the real readiness gate (mock values are tolerated only because APP_ENV is not production).
    await updateSettings(ctx, v, { status: 'ACTIVE' }, 'seed: local mock activation', 'seed');
    if (opts.finalStatus) { v = (await campaignBySlug(db, slug))!.config_version; await updateSettings(ctx, v, { status: opts.finalStatus as 'ENDED' }, 'seed', 'seed'); }
    console.log(`[seed] campaign ${slug} created (MOCK configuration)`);
  }

  /**
   * N8TH Secret Santa: the marketing brief as a MOCK campaign (config/campaign.n8-secret-santa.mock.json).
   * previewNow = open it from yesterday so the flow can be walked through before 25 Dec; the reward release days stay as briefed.
   */
  async function seedN8(previewNow: boolean, extraCustomers?: Buffer) {
    const n8 = JSON.parse(read('config/campaign.n8-secret-santa.mock.json').toString('utf8'));
    const existing = await campaignBySlug(db, n8.slug);
    if (existing) {
      if (process.env.SEED_N8_SYNC !== '1') { console.log(`[seed] campaign ${n8.slug} already exists — left untouched (SEED_N8_SYNC=1 re-applies the config file)`); return; }
      // Re-apply the config file to the existing local campaign through the normal admin services (versioned, audited).
      // Nothing is deleted: draws, members and stock already issued stay as they are.
      const ctx = { admin: owner, campaignId: existing.id, roles: ['OWNER', 'EXPORTER'] };
      const hasTerms = await db.query(`SELECT 1 FROM terms_versions WHERE campaign_id = $1 AND version = $2`, [existing.id, n8.termsVersion]);
      if (!hasTerms.rowCount) await publishTerms(ctx, { version: n8.termsVersion, reason: 'seed sync: terms text from the marketing review (22 Dec 2026), not yet approved', termsText: (n8.terms as string[]).join('\n'), privacyText: n8.privacyTextPlaceholder }, 'seed');
      const current = (await listRewards(existing.id)).rewards as { id: string; displayValue: string; version: number }[];
      for (const r of n8.rewards as { value: string; weight: number; stock: number; availableFrom: string | null; dailyCap: number | null }[]) {
        const cur = current.find((x) => x.displayValue === r.value);
        if (cur) await updateReward(ctx, cur.id, cur.version, { weight: r.weight, conditions: 'บาท', availableFrom: r.availableFrom, dailyCap: r.dailyCap }, 'seed sync: release day / daily cap from the marketing review (MOCK)', 'seed');
      }
      const cfg = (existing.config ?? {}) as Record<string, unknown>;
      await updateSettings(ctx, (await campaignBySlug(db, n8.slug))!.config_version, {
        startAt: previewNow ? new Date(Date.now() - 86_400_000).toISOString() : n8.startAt, endAtExclusive: n8.endAtExclusive, currentTermsVersion: n8.termsVersion,
        config: { ...cfg, brandLogo: n8.brandLogo, brandLogoCompact: n8.brandLogoCompact, hideTermsVersion: n8.hideTermsVersion, hideNoRewardDetails: n8.hideNoRewardDetails, verifyBy: n8.verifyBy, collectNickname: n8.collectNickname, logoCentered: n8.logoCentered, claimViaCs: n8.claimViaCs, csUrl: n8.csUrl, csUrlConfirmed: n8.csUrlConfirmed, sheetSync: n8.sheetSync,
          copy: { couponOverview: null, ...n8.copy, disclosure: previewNow ? 'ข้อมูลตัวอย่างจากบรีฟ — เปิดให้ทดลองก่อนวันจริง ยังไม่อนุมัติ' : 'ข้อมูลตัวอย่างจากบรีฟ — ยังไม่อนุมัติ' } },
      }, 'seed sync: MOCK configuration from the marketing review', 'seed');
      console.log(`[seed] campaign ${n8.slug} re-synced from the config file`);
      return;
    }
    const { id } = await createCampaign(owner, { slug: n8.slug, title: n8.title, themeKey: n8.themeKey }, 'seed');
    const ctx = { admin: owner, campaignId: id, roles: ['OWNER', 'EXPORTER'] };
    for (const [subject, , roles] of accounts) {
      if (subject === owner.subject) { await db.query(`INSERT INTO admin_grants(admin_id, campaign_id, role) VALUES ($1,$2,'EXPORTER') ON CONFLICT DO NOTHING`, [owner.id, id]); continue; }
      for (const role of roles) await db.query(`INSERT INTO admin_grants(admin_id, campaign_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [ids[subject], id, role]);
    }
    await publishTerms(ctx, { version: n8.termsVersion, reason: 'seed: terms text from the marketing brief (page 5), not yet approved', termsText: (n8.terms as string[]).join('\n'), privacyText: n8.privacyTextPlaceholder }, 'seed');
    for (const r of n8.rewards as { value: string; weight: number; stock: number; availableFrom: string | null; dailyCap: number | null }[]) {
      // visible:false — the brief says the prize table and the total are never shown to customers.
      await createReward(ctx, { name: 'P$', displayValue: r.value, conditions: 'บาท', weight: r.weight, stockTotal: r.stock, active: true, locked: false, visible: false,
        availableFrom: r.availableFrom, availableUntil: null, dailyCap: r.dailyCap }, 'seed: reward tier from the marketing brief (MOCK)', 'seed');
    }
    const approval = { approver: MOCK_NOTE, date: 'n/a', evidence: MOCK_NOTE };
    let v = (await campaignBySlug(db, n8.slug))!.config_version;
    await updateSettings(ctx, v, {
      startAt: previewNow ? new Date(Date.now() - 86_400_000).toISOString() : n8.startAt, endAtExclusive: n8.endAtExclusive,
      rewardMode: n8.rewardMode, redistribution: n8.redistribution, noRewardWeight: n8.noRewardWeight, currentTermsVersion: n8.termsVersion,
      config: {
        mock: true, timezone: 'Asia/Bangkok', defaultChances: n8.defaultChances, brandLogo: n8.brandLogo, brandLogoCompact: n8.brandLogoCompact, hideTermsVersion: n8.hideTermsVersion, hideNoRewardDetails: n8.hideNoRewardDetails, referencePrefix: n8.referencePrefix,
        verifyBy: n8.verifyBy, collectNickname: n8.collectNickname, logoCentered: n8.logoCentered, claimViaCs: n8.claimViaCs, csUrlConfirmed: n8.csUrlConfirmed, sheetSync: n8.sheetSync, copy: { ...n8.copy, disclosure: previewNow ? 'ข้อมูลตัวอย่างจากบรีฟ — เปิดให้ทดลองก่อนวันจริง ยังไม่อนุมัติ' : 'ข้อมูลตัวอย่างจากบรีฟ — ยังไม่อนุมัติ' },
        csUrl: n8.csUrl, claimPolicy: MOCK_NOTE, importPolicy: { sameMobileMultipleIds: 'CONFLICT', allowZeroChances: false, note: MOCK_NOTE },
        securityPolicy: MOCK_NOTE, peakConcurrency: 1, retentionPolicy: MOCK_NOTE, rewardConfigApproval: approval, uatApproval: approval, approvalEvidence: MOCK_NOTE,
        decisions: Object.fromEntries(['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10'].map((d) => [d, approval])),
      },
    }, 'seed: MOCK configuration from the marketing brief', 'seed');
    for (const [name, data] of [['customers-n8.mock.csv', read('fixtures/customers-n8.mock.csv')], ...(extraCustomers ? [['e2e-n8.csv', extraCustomers]] : [])] as [string, Buffer][]) {
      const p = await previewImport(ctx, [{ filename: name, data }], null, 'seed');
      if (p.needsMapping) throw new Error('seed import needs mapping');
      if (!p.alreadyImported) await commitImport(ctx, p.batchId, p.previewVersion, 'seed');
    }
    v = (await campaignBySlug(db, n8.slug))!.config_version;
    await updateSettings(ctx, v, { status: 'ACTIVE' }, 'seed: local mock activation', 'seed');
    console.log(`[seed] campaign ${n8.slug} created (MOCK configuration from the marketing brief${previewNow ? ', opened early for local preview' : ''})`);
  }

  const dayMs = 86_400_000;
  const now = Date.now();
  const customers = read('fixtures/customers-valid.csv');
  if (e2e) {
    // Extra synthetic customers so each browser test owns a fresh identity. 0811xxxxxx numbers are fabricated.
    const lines = ['Brand ID,Registered Mobile,Total Chances'];
    for (let i = 1; i <= 140; i++) lines.push(`E2E${String(i).padStart(4, '0')},08110${String(i).padStart(5, '0')},${i % 4 === 0 ? 2 : 1}`);
    await seedCampaign('christmas-mock', mock.title, { startAt: new Date(now - dayMs).toISOString(), endAtExclusive: mock.endAtExclusive }, { customers });
    const c = await campaignBySlug(db, 'christmas-mock');
    const ctx = { admin: owner, campaignId: c!.id, roles: ['OWNER'] };
    const p = await previewImport(ctx, [{ filename: 'e2e-customers.csv', data: Buffer.from(lines.join('\n')) }], null, 'seed');
    if (!p.needsMapping && !p.alreadyImported) await commitImport(ctx, p.batchId, p.previewVersion, 'seed');
    await seedCampaign('soon-mock', 'Coming Soon Mock', { startAt: new Date(now + 30 * dayMs).toISOString(), endAtExclusive: new Date(now + 60 * dayMs).toISOString() });
    await seedCampaign('ended-mock', 'Ended Mock', { startAt: new Date(now - 60 * dayMs).toISOString(), endAtExclusive: new Date(now - 30 * dayMs).toISOString() });
    await seedCampaign('maint-mock', 'Maintenance Mock', { startAt: new Date(now - dayMs).toISOString(), endAtExclusive: new Date(now + 30 * dayMs).toISOString() }, { finalStatus: 'MAINTENANCE' });
    await seedCampaign('newyear-sample', 'New Year Sample', { startAt: new Date(now - dayMs).toISOString(), endAtExclusive: new Date(now + 30 * dayMs).toISOString() },
      { customers: Buffer.from('Brand ID,Registered Mobile,Total Chances\nNY0001,0812000001,1\n'), customersName: 'ny.csv' });
    const ny = await campaignBySlug(db, 'newyear-sample');
    // Fabricated N8 members for the browser tests (0833xxxxxx numbers do not belong to anyone).
    const n8Lines = ['Brand ID,Phone no.,Nick name N8'];
    for (let i = 1; i <= 60; i++) n8Lines.push(`N8E2E${String(i).padStart(4, '0')},08330${String(i).padStart(5, '0')},e2eNick${String(i).padStart(3, '0')}`);
    await seedN8(true, Buffer.from(n8Lines.join('\n')));
    if (ny && ny.theme_key !== 'sample-newyear') await updateSettings({ admin: owner, campaignId: ny.id, roles: ['OWNER'] }, ny.config_version, { themeKey: 'sample-newyear' }, 'seed: theme switch sample', 'seed');
  } else {
    await seedCampaign('christmas-mock', mock.title, { startAt: new Date(now - dayMs).toISOString(), endAtExclusive: mock.endAtExclusive }, { customers });
    // SEED_N8_PREVIEW=1 opens the N8 campaign from yesterday so it can be tried before 25 Dec; otherwise it keeps the briefed dates.
    await seedN8(process.env.SEED_N8_PREVIEW === '1');
  }

  if (!process.env.SEED_ADMIN_PASSWORD) {
    const out = path.resolve('.data/local-accounts.txt');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, ['LOCAL TEST ACCOUNTS (synthetic, generated by npm run db:seed — do not reuse anywhere else)', `password for all accounts: ${password}`, ...accounts.map(([s, , r]) => `${s}  roles=${r.join('+')}`),
      '', 'Customer (synthetic): Brand ID 00001234 / mobile 0800000001 at /c/christmas-mock',
      'N8TH Secret Santa (synthetic members, fixtures/customers-n8.mock.csv): mobile 0822000001 (phone only) at /c/n8th-secret-santa', ''].join('\n'));
    console.log(`[seed] admin accounts written to ${out}`);
  }
  await closePool();
}

main().catch((e) => { console.error('[seed] failed:', e.message); process.exit(1); });
