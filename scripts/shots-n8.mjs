// Walks the N8TH Secret Santa mock campaign once per synthetic member and saves a screenshot of every screen.
// Usage: node scripts/shots-n8.mjs [baseUrl] [memberNo 1-8]   (members come from fixtures/customers-n8.mock.csv)
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const base = process.argv[2] ?? 'http://localhost:3000';
const no = Number(process.argv[3] ?? 1);
const member = fs.readFileSync('fixtures/customers-n8.mock.csv', 'utf8').trim().split('\n')[no].split(',');
const out = 'artifacts/n8/screenshots';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
const page = await ctx.newPage();
const shot = async (name) => { await page.waitForTimeout(500); await page.screenshot({ path: `${out}/${name}.png` }); console.log('saved', name); };
await page.goto(`${base}/c/n8th-secret-santa`);
await page.locator('[data-screen="landing"]').waitFor();
await page.locator('.cs-root[data-hydrated="true"]').waitFor();
await shot('01-landing');
await page.getByRole('button', { name: 'เข้าร่วมกิจกรรม' }).click();
await page.locator('[data-testid="terms-body"]').waitFor();
await shot('02-terms-unticked');
await page.locator('.cs-check input').check();
await shot('02-terms-ticked');
await page.getByRole('button', { name: 'ไปหน้าสุ่มของขวัญ' }).click();
await page.locator('[data-screen="verify"]').waitFor();
await page.fill('#cs-brand', member[2].toLowerCase());
await page.fill('#cs-mobile', member[1]);
await page.getByRole('button', { name: 'ตรวจสอบสิทธิ์' }).click();
await page.locator('[data-testid="verify-error"]').waitFor();
await shot('03-verify-wrong-case');
await page.fill('#cs-brand', member[2]);
await page.getByRole('button', { name: 'ตรวจสอบสิทธิ์' }).click();
const first = await Promise.race([
  page.locator('[data-screen="gifts"]').waitFor().then(() => 'gifts'),
  page.locator('[data-screen="result"]').waitFor().then(() => 'result'),
]);
if (first === 'gifts') {
  await shot('04-gifts');
  await page.locator('.cs-gifts button').first().click();
  await page.locator('[data-screen="opening"]').waitFor();
  await shot('05-opening');
  await page.locator('[data-testid="mystery-coupon"]').waitFor({ timeout: 15000 });
  await shot('06-coupon');
  await page.locator('[data-testid="reveal-button"]').click();
  await page.locator('[data-screen="result"]').waitFor();
  await page.waitForTimeout(1500);
  const win = await page.locator('[data-testid="voucher"]').count();
  await shot(win ? '07-result-win' : '07-result-no-prize');
  console.log('outcome', win ? 'WIN' : 'NO PRIZE', await page.locator('[data-testid="win-headline"], [data-testid="no-reward"]').first().innerText());
} else {
  await shot('08-already-joined');
  console.log('already joined:', await page.locator('[data-testid="already-joined"]').innerText().catch(() => '(no line)'));
}
await browser.close();
