// Dev helper for visual review: walks the seven customer screens in the ISOLATED DEMO target (mock data only,
// no database) and saves a screenshot of each, including frames of the opening animation.
// Usage: node scripts/shots-flow.mjs <outDir> <width> <height> [demoUrl]   (needs DEMO_ACCESS_CODE in env or .env.local)
import { chromium, webkit } from '@playwright/test';
import fs from 'node:fs';

const [out = '.data/shots-v2', w = '390', h = '844', base = 'http://localhost:3200', engine = 'chromium'] = process.argv.slice(2);
const code = process.env.DEMO_ACCESS_CODE ?? /^DEMO_ACCESS_CODE=(.+)$/m.exec(fs.existsSync('.env.local') ? fs.readFileSync('.env.local', 'utf8') : '')?.[1]?.trim();
if (!code) throw new Error('DEMO_ACCESS_CODE not found');
fs.mkdirSync(out, { recursive: true });
const browser = await (engine === 'webkit' ? webkit : chromium).launch();
const ctx = await browser.newContext({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
const shot = async (name, wait = 350) => { await page.waitForTimeout(wait); await page.screenshot({ path: `${out}/${name}-${w}x${h}.png`, fullPage: true }); };

await page.goto(base);
await page.getByLabel('Access code').fill(code);
await page.getByRole('button', { name: 'Enter demo' }).click();
await page.getByTestId('demo-forced').waitFor();
await page.getByTestId('demo-capture').click(); // hide the studio controls; the watermark stays
await page.locator('.cs-stage').waitFor();
await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
await shot('01-landing', 900);
await page.getByRole('button', { name: 'ร่วมกิจกรรม', exact: true }).click();
await page.getByTestId('terms-body').waitFor();
await shot('02-terms');
await page.getByRole('checkbox').check();
await page.getByRole('button', { name: 'ดำเนินการต่อ' }).click();
await page.getByLabel('Brand ID / Customer ID').waitFor();
await shot('03-verify');
await page.getByRole('button', { name: 'ตรวจสอบสิทธิ์' }).click();
const gift = page.getByRole('button', { name: 'เลือกกล่องของขวัญ 5', exact: true });
await gift.waitFor();
await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
await shot('04-gifts', 700);
await gift.hover();
await shot('04b-gifts-hover');
// Fake the page clock so the timed hand-over to the result screen waits while each animation frame is captured.
await page.clock.install();
await page.clock.pauseAt(new Date(Date.now() + 1000));
await gift.click();
await page.clock.runFor(400);
await page.locator('.cs-box .lid').waitFor();
// Freeze the CSS animations at chosen points so every frame can be reviewed.
// Frames are absolute times on the animation clock (ms after the opening screen appears).
// Mote particles run on their own (delayed) animations; only freeze the ones tied to the full sequence length.
for (const [name, at] of [['05a-opening-0250ms', 250], ['05b-opening-1000ms', 1000], ['05c-opening-1500ms', 1500], ['05d-opening-2300ms', 2300], ['05e-opening-3000ms', 3000], ['05f-opening-3900ms', 3900]]) {
  await page.evaluate((ms) => { for (const a of document.getAnimations()) { const t = a.effect?.getComputedTiming(); if (t && typeof t.duration === 'number' && t.duration > 1500 && t.iterations === 1) { a.pause(); a.currentTime = ms; } } }, at);
  await shot(name, 150);
}
await page.clock.runFor(4200);
await page.clock.resume();
const coupon = page.getByTestId('mystery-coupon');
await coupon.waitFor({ timeout: 15000 });
await shot('06-coupon', 600);
await coupon.click();
await page.getByTestId('result-reference').waitFor({ timeout: 15000 });
await shot('07-result', 600);
console.log(errors.length ? errors.join('\n') : 'no browser errors');
await browser.close();
