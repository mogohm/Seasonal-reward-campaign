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
  const { createReward } = await import('../src/server/rewards/admin');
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
        mock: true, timezone: 'Asia/Bangkok', defaultChances: mock.defaultChances, brandLogo: '/themes/christmas/brand-placeholder.svg', referencePrefix: 'MOCK',
        copy: { tagline: 'เปิดกล่องของขวัญ รับคูปองพิเศษ!', couponOverview: 'คูปองส่วนลดพิเศษ (รายการตัวอย่าง รอยืนยัน)', dateNote: 'วันที่ตัวอย่าง', disclosure: mock.simulationLabel,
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
    if (ny && ny.theme_key !== 'sample-newyear') await updateSettings({ admin: owner, campaignId: ny.id, roles: ['OWNER'] }, ny.config_version, { themeKey: 'sample-newyear' }, 'seed: theme switch sample', 'seed');
  } else {
    await seedCampaign('christmas-mock', mock.title, { startAt: new Date(now - dayMs).toISOString(), endAtExclusive: mock.endAtExclusive }, { customers });
  }

  if (!process.env.SEED_ADMIN_PASSWORD) {
    const out = path.resolve('.data/local-accounts.txt');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, ['LOCAL TEST ACCOUNTS (synthetic, generated by npm run db:seed — do not reuse anywhere else)', `password for all accounts: ${password}`, ...accounts.map(([s, , r]) => `${s}  roles=${r.join('+')}`),
      '', 'Customer (synthetic): Brand ID 00001234 / mobile 0800000001 at /c/christmas-mock', ''].join('\n'));
    console.log(`[seed] admin accounts written to ${out}`);
  }
  await closePool();
}

main().catch((e) => { console.error('[seed] failed:', e.message); process.exit(1); });
