// Records a walkthrough video of the customer flow (landing → terms → verify → pick a gift → opening → mystery coupon → result).
// Uses one draw of the given SYNTHETIC customer, so run it against a local/test stack only.
// Usage: node scripts/record-customer-video.mjs <baseUrl> <outFile.webm> <width> <height> <brandId> <mobile> [slug] [fresh|returning]
//   returning = a customer with 2 chances: first draw, leave, come back (lands on gift selection), history, second draw.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [base = 'http://localhost:3000', out = 'docs/video/customer-flow.webm', w = '390', h = '844', brandId = '', mobile = '', slug = 'christmas-mock', mode = 'fresh'] = process.argv.slice(2);
if (!brandId || !mobile) throw new Error('brandId and mobile of a synthetic customer are required');
const size = { width: Number(w), height: Number(h) };
const mobileLayout = size.width < 700;
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
const tmp = fs.mkdtempSync(path.join(path.dirname(path.resolve(out)), '.rec-'));

// Playwright records picture only. The site's sound is made in the page (Web Audio), so the page records what it
// sends to the speakers and ffmpeg (path in FFMPEG, optional) adds it to the video afterwards.
const ffmpeg = process.env.FFMPEG || '';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: size, recordVideo: { dir: tmp, size }, locale: 'th-TH', timezoneId: 'Asia/Bangkok', hasTouch: mobileLayout, isMobile: mobileLayout });
if (ffmpeg) await ctx.addInitScript(() => {
  const connect = AudioNode.prototype.connect;
  const rec = (window.__rec = { chunks: [], startedAt: 0, stop: null });
  let tap = null;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (dest instanceof AudioDestinationNode) {
      if (!tap) {
        tap = dest.context.createMediaStreamDestination();
        const mr = new MediaRecorder(tap.stream, { mimeType: 'audio/webm;codecs=opus' });
        mr.ondataavailable = (e) => { if (e.data.size) rec.chunks.push(e.data); };
        rec.stop = () => new Promise((res) => {
          mr.onstop = async () => {
            const bytes = new Uint8Array(await new Blob(rec.chunks).arrayBuffer());
            let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            res(btoa(s));
          };
          mr.stop();
        });
        mr.start(500);
        rec.startedAt = Date.now();
      }
      connect.call(this, tap);
    }
    return connect.call(this, dest, ...rest);
  };
});
const videoStartedAt = Date.now();
const page = await ctx.newPage();
const pause = (ms) => page.waitForTimeout(ms);
/** Scroll like a person would, so the viewer can read along. */
async function glide(target, { step = 6, to = 'bottom' } = {}) {
  await target.evaluate(async (el, { step, to }) => {
    const node = el === document.body ? document.scrollingElement : el;
    const end = to === 'bottom' ? node.scrollHeight - node.clientHeight : 0;
    const dir = end > node.scrollTop ? 1 : -1;
    while (dir * (end - node.scrollTop) > 1) { node.scrollTop += dir * step; await new Promise((r) => requestAnimationFrame(r)); }
  }, { step, to });
}

/** Landing → terms (read, accept) → verify. Returns once the server has routed the customer onward. */
async function enter() {
  await page.goto(`${base}/c/${slug}`);
  await page.locator('.cs-root[data-hydrated="true"]').waitFor();
  await pause(2600);
  await page.getByRole('button', { name: /^(เข้า)?ร่วมกิจกรรม$/ }).click();
  // Terms: only the legal text scrolls; the consent box and the button stay on screen.
  const terms = page.getByTestId('terms-body');
  await terms.waitFor();
  await pause(1500);
  await glide(terms, { step: 4 });
  await pause(800);
  await page.getByRole('checkbox').check();
  await pause(900);
  await page.getByRole('button', { name: /ดำเนินการต่อ|ไปหน้าสุ่มของขวัญ/ }).click();
  const id = page.getByLabel(/Brand ID \/ Customer ID|Nickname N8/);
  await id.waitFor();
  await pause(1200);
  await id.pressSequentially(brandId, { delay: 110 });
  await pause(400);
  await page.getByLabel(/เบอร์โทรศัพท์มือถือ/).pressSequentially(mobile, { delay: 110 });
  await pause(1000);
  await page.getByRole('button', { name: 'ตรวจสอบสิทธิ์' }).click();
  await page.waitForURL(/\/(gifts|coupon|result)$/, { timeout: 15000 });
}
/** Screen 06: the sealed coupon waits; show that it does, then tap it once. */
async function tapCoupon() {
  await page.waitForURL(/\/coupon$/, { timeout: 30000 });
  const coupon = page.getByTestId('mystery-coupon');
  await coupon.waitFor();
  await pause(3200); // nothing happens until the customer taps
  await coupon.hover().catch(() => {});
  await pause(500);
  await coupon.click();
  await page.waitForURL(/\/result$/, { timeout: 30000 });
}
/** Pick a box, watch the whole (non-skippable) opening animation, tap the mystery coupon, stay on the result. */
async function drawOnce(giftNo) {
  const gift = page.getByRole('button', { name: `เลือกกล่องของขวัญ ${giftNo}`, exact: true });
  await gift.waitFor();
  await pause(2800);
  await gift.hover().catch(() => {});
  await pause(700);
  await gift.click();
  await page.waitForURL(/\/opening$/, { timeout: 30000 });
  await tapCoupon();
  await page.getByTestId('result-reference').waitFor();
  await pause(3500);
  await glide(page.locator('body'), { step: 3 });
  await pause(1500);
  await glide(page.locator('body'), { step: 8, to: 'top' });
  await pause(1200);
}

let ok = false;
try {
  await enter();
  if (/\/coupon$/.test(page.url())) await tapCoupon(); // a draw from an earlier visit whose coupon was never opened
  if (/\/result$/.test(page.url())) {
    // Either a committed result that was never shown (recovered first) or no chance left: show it, continue only if allowed.
    await page.getByTestId('result-reference').waitFor();
    await pause(3000);
    const more = page.getByRole('button', { name: /เปิดกล่องถัดไป/ });
    if (await more.isVisible().catch(() => false)) { await more.click(); await page.waitForURL(/\/gifts$/, { timeout: 15000 }); await drawOnce(3); }
  } else {
    await drawOnce(3);
  }
  if (mode === 'returning') {
    // Leave, come back in a new session: with a chance left the customer now starts at gift selection.
    await page.getByRole('button', { name: 'กลับหน้าหลัก' }).click();
    await pause(1500);
    await ctx.clearCookies();
    await enter();
    await page.waitForURL(/\/gifts$/, { timeout: 15000 });
    await pause(2500);
    await page.getByRole('button', { name: 'ดูประวัติรางวัลเดิม' }).click();
    await page.getByTestId('history').waitFor();
    await pause(3000);
    await page.getByRole('button', { name: /กลับไปเลือกกล่อง/ }).click();
    await page.waitForURL(/\/gifts$/, { timeout: 15000 });
    await drawOnce(5);
    await page.getByRole('button', { name: /ดูประวัติรางวัลทั้งหมด/ }).click();
    await page.getByTestId('history').waitFor();
    await pause(3500);
  }
  ok = true;
} finally {
  const video = page.video();
  const audio = ffmpeg ? await page.evaluate(async () => (window.__rec?.stop ? { at: window.__rec.startedAt, data: await window.__rec.stop() } : null)).catch(() => null) : null;
  await ctx.close(); // finalises the recording
  await browser.close();
  if (video) {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    if (audio?.data) {
      const a = path.join(tmp, 'audio.webm');
      fs.writeFileSync(a, Buffer.from(audio.data, 'base64'));
      const delay = Math.max(0, audio.at - videoStartedAt);
      execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', await video.path(), '-i', a, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', `adelay=${delay}:all=1`, '-c:a', 'libopus', '-b:a', '96k', path.resolve(out)]);
      console.log(`sound added (starts ${delay} ms into the video)`);
    } else {
      if (ffmpeg) console.log('no sound was captured: video is silent');
      fs.copyFileSync(await video.path(), out);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(ok ? `recorded ${out}` : `flow did not finish — partial recording at ${out}`);
if (!ok) process.exitCode = 1;
