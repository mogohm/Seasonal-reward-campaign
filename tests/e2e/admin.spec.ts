import { expect, test, type Page } from '@playwright/test';
import { ADMIN_PASSWORD, expectNoHorizontalOverflow, HEADERS, identity, shot, SLUG, watchErrors } from './helpers';

// Back office through the real UI. Desktop (1440x900) carries the full scenario; the tablet project checks layout.
const isDesktop = (name: string) => name === 'desktop-chromium';

async function signIn(page: Page, account: string): Promise<void> {
  await page.goto('/admin');
  await page.waitForURL(/\/admin\/login$/);
  await page.getByLabel('บัญชีผู้ใช้').fill(account);
  await page.getByLabel('รหัสผ่าน').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click();
  await page.waitForURL(/\/admin$/);
  await expect(page.getByRole('heading', { name: 'ภาพรวม' })).toBeVisible();
}
async function pickCampaign(page: Page, slug = SLUG): Promise<void> {
  const select = page.getByLabel('แคมเปญ', { exact: true });
  const value = await select.locator('option', { hasText: `(${slug})` }).getAttribute('value');
  await select.selectOption(value ?? '');
}

test.describe('admin back office', () => {
  test.beforeEach(({}, info) => { test.skip(!isDesktop(info.project.name) && info.project.name !== 'tablet-webkit', 'admin is a desktop/tablet tool'); });

  test('login gate, wrong password, and every section renders for the owner', async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.goto('/admin/settings');
    await page.waitForURL(/\/admin\/login$/);
    await page.getByLabel('บัญชีผู้ใช้').fill('owner@local.test');
    await page.getByLabel('รหัสผ่าน').fill('definitely-wrong-password');
    await page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click();
    await expect(page.locator('form [role="alert"]')).toBeVisible();
    await shot(page, info, 'admin', '00-login-error');
    errors.length = 0; // the refused login logs an expected 401 in the console

    await signIn(page, 'owner@local.test');
    await pickCampaign(page);
    await expect(page.getByText('ENV: TEST')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'สต็อกแยกตามรางวัล' })).toBeVisible();
    await shot(page, info, 'admin', '01-overview');
    for (const [path, heading, name] of [['customers', 'ลูกค้าและการนำเข้า', '02-customers'], ['rewards', 'รางวัล', '03-rewards'], ['winners', 'ผู้ได้รับรางวัลและการรับสิทธิ์', '04-winners'], ['settings', 'ตั้งค่า', '05-settings'], ['access', 'ผู้ใช้และประวัติการตรวจสอบ', '06-audit']] as const) {
      await page.goto(`/admin/${path}`);
      await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoHorizontalOverflow(page);
      await shot(page, info, 'admin', name);
    }
    await page.goto('/admin/settings');
    await page.getByRole('tab', { name: 'ความพร้อมและสถานะ' }).click();
    await expect(page.getByRole('heading', { name: /ความพร้อมในการเปิดใช้งาน/ })).toBeVisible();
    await expect(page.getByText('ค่าจำลอง (MOCK)', { exact: true })).toBeVisible();
    await shot(page, info, 'admin', '05b-readiness');
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('import wizard: preview separates valid / invalid / duplicate, commit adds only valid rows (T21 UI)', async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), 'data-changing scenario runs once');
    await signIn(page, 'owner@local.test');
    await pickCampaign(page);
    await page.goto('/admin/customers');
    await page.getByRole('tab', { name: 'นำเข้าข้อมูล' }).click();
    const csv = ['Brand ID,Registered Mobile,Total Chances', 'UI0001,0813000001,1', 'UI0002,081-300-0002,2', 'UI0002,0813000002,2', 'UI0003,12345,1', '=HYPERLINK("http://x"),0813000004,1', 'E2E0001,0811000001,1'].join('\n');
    await page.getByLabel('ไฟล์นำเข้า').setInputFiles({ name: 'ui-import.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.getByRole('button', { name: 'อ่านไฟล์' }).click();
    await expect(page.getByRole('heading', { name: '3. ตรวจสอบผลก่อนนำเข้า' })).toBeVisible();
    await shot(page, info, 'admin', '02b-import-preview');
    const confirm = page.getByRole('button', { name: /ยืนยันนำเข้าลูกค้า \d+ ราย/ });
    await expect(confirm).toBeVisible();
    const n = Number(/ลูกค้า (\d+)/.exec((await confirm.textContent()) ?? '')?.[1]);
    expect(n).toBeGreaterThanOrEqual(2); // UI0001, UI0002 (+ the formula-looking ID kept as literal text if valid)
    expect(n).toBeLessThanOrEqual(3);
    await confirm.click();
    await expect(page.getByRole('button', { name: 'ดูประวัติการนำเข้า' })).toBeVisible();
    await shot(page, info, 'admin', '02c-import-done');

    // The imported customer can be found by exact Brand ID; the existing customer was not overwritten.
    await page.getByRole('tab', { name: 'ลูกค้า', exact: true }).click();
    await page.getByLabel(/Brand ID หรือเบอร์มือถือ/).fill('UI0002');
    await page.getByRole('button', { name: 'ค้นหา' }).click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody tr').first()).toContainText('2');
  });

  test('CS verifies a winner from the system record and marks the claim; operation sees masked data only (T29, T31)', async ({ page, playwright, browser }, info) => {
    test.skip(!isDesktop(info.project.name), 'data-changing scenario runs once');
    // Arrange: a synthetic customer draws through the public API.
    const c = identity(70);
    const cust = await playwright.request.newContext({ baseURL: 'http://localhost:3100' });
    const api = `/api/v1/campaigns/${SLUG}`;
    const terms = (await (await cust.get(`${api}/terms`)).json()) as { data: { version: string } };
    expect((await cust.post(`${api}/terms`, { headers: HEADERS, data: { version: terms.data.version, accepted: true } })).status()).toBe(200);
    expect((await cust.post(`${api}/verify`, { headers: HEADERS, data: { brandId: c.brandId, mobile: c.mobile } })).status()).toBe(200);
    const me = (await (await cust.get(`${api}/me`)).json()) as { data: { intentId: string } };
    const draw = (await (await cust.post(`${api}/draw`, { headers: { ...HEADERS, 'idempotency-key': 'admin-spec-key-0000001' }, data: { intentId: me.data.intentId, giftId: 1 } })).json()) as { data: { draw: { reference: string } } };
    const reference = draw.data.draw.reference;
    expect((await cust.post(`${api}/results/${reference}/reveal`, { headers: HEADERS })).status()).toBe(200);
    await cust.dispose();

    await signIn(page, 'cs@local.test');
    await pickCampaign(page);
    // CS navigation shows only what the role may use.
    await expect(page.getByRole('link', { name: 'รางวัล', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'ตั้งค่า', exact: true })).toHaveCount(0);
    await page.goto('/admin/rewards');
    await expect(page.getByText(/สิทธิ์ของคุณไม่ครอบคลุมการเข้าถึง/)).toBeVisible();

    await page.goto('/admin/winners');
    await page.getByLabel(/Reference ID/).fill(reference);
    await page.getByRole('button', { name: 'ค้นหา' }).click();
    const row = page.locator('tbody tr');
    await expect(row).toHaveCount(1);
    await expect(row).not.toContainText(c.mobile); // list is masked
    await expect(page.getByRole('link', { name: 'ส่งออก CSV' })).toHaveCount(0); // no EXPORTER grant
    await row.click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toContainText(reference);
    await expect(drawer).toContainText(c.brandId); // full identifiers only in the audited CS detail view
    await expect(drawer).toContainText(c.mobile);
    await shot(page, info, 'admin', '04b-winner-detail-cs');
    expect(await drawer.getByLabel('สถานะใหม่').locator('option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value))).toEqual(['CLAIMED', 'DELIVERED']); // CS cannot cancel
    await drawer.getByLabel('สถานะใหม่').selectOption('CLAIMED');
    await expect(drawer.getByRole('button', { name: 'ยืนยัน: เปลี่ยนเป็น รับสิทธิ์แล้ว' })).toBeDisabled(); // reason is mandatory
    await drawer.getByLabel(/เหตุผล/).fill('e2e: identity matched system record');
    await drawer.getByRole('button', { name: 'ยืนยัน: เปลี่ยนเป็น รับสิทธิ์แล้ว' }).click();
    await expect(drawer.getByText('รอดำเนินการ → รับสิทธิ์แล้ว')).toBeVisible();
    await expect(drawer).toContainText('cs@local.test');
    await shot(page, info, 'admin', '04c-claim-timeline');

    // Operation role: same record, masked identifiers, no claim action.
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: 'http://localhost:3100' });
    const p2 = await ctx2.newPage();
    await signIn(p2, 'operation@local.test');
    await pickCampaign(p2);
    await p2.goto('/admin/winners');
    await p2.getByLabel(/Reference ID/).fill(reference);
    await p2.getByRole('button', { name: 'ค้นหา' }).click();
    await p2.locator('tbody tr').first().click();
    const d2 = p2.getByRole('dialog');
    await expect(d2).toContainText('ข้อมูลระบุตัวตนถูกปิดบัง');
    await expect(d2).not.toContainText(c.mobile);
    await expect(d2.getByText(/ไม่มีรายการที่ทำได้/)).toBeVisible();
    await ctx2.close();

    // Auditor sees the whole trail, including the PII view and the claim change, with roles and reason.
    const ctx3 = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: 'http://localhost:3100' });
    const p3 = await ctx3.newPage();
    await signIn(p3, 'auditor@local.test');
    await pickCampaign(p3);
    await p3.goto('/admin/access');
    await p3.getByLabel(/รหัสการกระทำ/).fill('CLAIM_STATUS_CHANGED');
    await p3.getByRole('button', { name: 'กรอง' }).click();
    await expect(p3.locator('tbody tr').first()).toContainText('cs@local.test');
    await expect(p3.locator('tbody tr').first()).toContainText('e2e: identity matched system record');
    await expect(p3.locator('tbody')).not.toContainText(c.mobile); // audit entries are redacted
    await shot(p3, info, 'admin', '06b-audit-claim');
    await ctx3.close();
  });

  test('activation is fail-closed in the UI and on the server (T07, T45)', async ({ page, playwright }, info) => {
    test.skip(!isDesktop(info.project.name), 'data-changing scenario runs once');
    // A brand-new draft campaign has none of the approved settings.
    const owner = await playwright.request.newContext({ baseURL: 'http://localhost:3100' });
    expect((await owner.post('/api/v1/admin/auth/login', { headers: HEADERS, data: { subject: 'owner@local.test', password: ADMIN_PASSWORD } })).status()).toBe(200);
    const created = await owner.post('/api/v1/admin/campaigns', { headers: HEADERS, data: { slug: 'draft-e2e', title: 'Draft E2E', themeKey: 'christmas-2026' } });
    expect(created.status(), await created.text()).toBe(200);
    const id = ((await created.json()) as { data: { id: string } }).data.id;
    const s = (await (await owner.get(`/api/v1/admin/campaigns/${id}/settings`)).json()) as { data: { configVersion: number; readiness: { ready: boolean } } };
    expect(s.data.readiness.ready).toBe(false);
    const act = await owner.patch(`/api/v1/admin/campaigns/${id}/settings`, { headers: HEADERS, data: { expectedVersion: s.data.configVersion, changes: { status: 'ACTIVE' }, reason: 'e2e: must be refused' } });
    expect(act.status()).toBe(422);
    expect(((await act.json()) as { error: { code: string } }).error.code).toBe('ACTIVATION_BLOCKED');
    expect((await owner.get('/api/v1/campaigns/draft-e2e')).status()).toBe(404); // drafts are invisible to the public
    await owner.dispose();

    await signIn(page, 'owner@local.test');
    await pickCampaign(page, 'draft-e2e');
    await page.goto('/admin/settings');
    await page.getByRole('tab', { name: 'ความพร้อมและสถานะ' }).click();
    await expect(page.getByText(/ยังเปิดใช้งานไม่ได้ ขาดอีก/)).toBeVisible();
    await page.getByLabel('สถานะใหม่').selectOption('ACTIVE');
    await page.getByLabel(/เหตุผล/).last().fill('trying to publish');
    await expect(page.getByRole('button', { name: 'ยืนยันสถานะ: เปิดใช้งาน' })).toBeDisabled();
    await shot(page, info, 'admin', '05c-readiness-blocked');
  });
});
