// Dev helper: signs in to the back office and saves a screenshot of every section.
// Usage: node scripts/shots-admin.mjs <baseUrl> <outDir> <width> <height> <account> <password>
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const [base = 'http://localhost:3000', out = '.data/shots', w = '1440', h = '900', account = 'owner@local.test', password = process.env.SEED_ADMIN_PASSWORD ?? ''] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: Number(w), height: Number(h) } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
const tag = account.split('@')[0];
const shot = async (name) => { await page.waitForTimeout(500); await page.screenshot({ path: `${out}/admin-${tag}-${name}-${w}x${h}.png`, fullPage: true }); };

await page.goto(`${base}/admin`, { waitUntil: 'networkidle' });
await page.waitForURL(/\/admin\/login$/);
await shot('00-login');
await page.getByLabel('บัญชีผู้ใช้').fill(account);
await page.getByLabel('รหัสผ่าน').fill(password);
await page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click();
await page.waitForURL(/\/admin$/);
for (const [path, name] of [['', '01-overview'], ['/customers', '02-customers'], ['/rewards', '03-rewards'], ['/winners', '04-winners'], ['/settings', '05-settings'], ['/access', '06-access']]) {
  await page.goto(`${base}/admin${path}`, { waitUntil: 'networkidle' });
  await shot(name);
  if (name === '05-settings') {
    const tab = page.getByRole('tab', { name: 'ความพร้อมและสถานะ' });
    if (await tab.isVisible().catch(() => false)) { await tab.click(); await shot('05b-readiness'); }
  }
  if (name === '04-winners') {
    const row = page.locator('tbody tr').first();
    if (await row.isVisible().catch(() => false)) { await row.click(); await shot('04b-winner-detail'); }
  }
}
console.log(errors.length ? errors.join('\n') : 'no browser errors');
await browser.close();
