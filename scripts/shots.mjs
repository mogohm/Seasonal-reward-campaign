// Dev helper: walks the six customer screens and saves screenshots. Usage: node scripts/shots.mjs <baseUrl> <outDir> <width> <height> [brandId] [mobile]
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const [base = 'http://localhost:3000', out = '.data/shots', w = '390', h = '844', brandId = '00001234', mobile = '0800000001', slug = 'christmas-mock'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 2, locale: 'th-TH' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
const shot = async (name) => { await page.waitForTimeout(350); await page.screenshot({ path: `${out}/${name}-${w}x${h}.png`, fullPage: true }); };

await page.goto(`${base}/c/${slug}`, { waitUntil: 'networkidle' });
await shot('01-landing');
await page.getByRole('button', { name: 'ร่วมกิจกรรม', exact: true }).click();
await page.getByTestId('terms-body').waitFor();
await shot('02-terms');
const skip = page.getByRole('button', { name: 'ไปที่ท้ายเงื่อนไข' });
if (await skip.isVisible().catch(() => false)) await skip.click();
await page.getByRole('checkbox').check();
await page.getByRole('button', { name: 'ดำเนินการต่อ' }).click();
await page.getByLabel('Brand ID / Customer ID').fill(brandId);
await page.getByLabel(/เบอร์โทรศัพท์มือถือ/).fill(mobile);
await shot('03-verify');
await page.getByRole('button', { name: 'ตรวจสอบสิทธิ์' }).click();
await page.waitForURL(/\/(gifts|result)$/);
if (page.url().endsWith('/gifts')) {
  await page.getByRole('button', { name: 'เลือกกล่องของขวัญ 2' }).waitFor();
  await shot('04-gifts');
  await page.getByRole('button', { name: 'เลือกกล่องของขวัญ 2' }).click();
  await page.waitForURL(/\/opening$/);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/05-opening-${w}x${h}.png` });
  await page.waitForURL(/\/result$/);
}
await page.getByTestId('result-reference').waitFor();
await shot('06-result');
console.log(errors.length ? errors.join('\n') : 'no browser errors');
await browser.close();
