// Records a walkthrough video of the customer flow (landing → terms → verify → pick a gift → opening → mystery coupon → result).
// Uses one draw of the given SYNTHETIC customer, so run it against a local/test stack only.
// Usage: node scripts/record-customer-video.mjs <baseUrl> <outFile.webm> <width> <height> <brandId> <mobile> [slug] [fresh|returning]
//   returning = a customer with 2 chances: first draw, leave, come back (lands on gift selection), history, second draw.
//   Flags, joined with "+": notfound (a wrong phone number first, then the right one), mute (sound off and on again
//   at gift selection), rejoin (after the result: leave, come back, see the earlier result), closed (landing only:
//   the campaign is not open). Example: fresh+notfound+rejoin
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [base = 'http://localhost:3000', out = 'docs/video/customer-flow.webm', w = '390', h = '844', brandId = '', mobile = '', slug = 'christmas-mock', mode = 'fresh'] = process.argv.slice(2);
if (!brandId || !mobile) throw new Error('brandId and mobile of a synthetic customer are required');
const flags = new Set(mode.split('+'));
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
/** Sound recorded by the page so far (one piece per page load), with the moment each piece started. */
const soundPieces = [];
async function collectSound() {
  if (!ffmpeg) return;
  const piece = await page.evaluate(async () => {
    const r = window.__rec;
    if (!r?.stop) return null;
    const stop = r.stop; r.stop = null;
    return { at: r.startedAt, data: await stop() };
  }).catch(() => null);
  if (piece?.data) soundPieces.push(piece);
}
/** Scroll like a person would, so the viewer can read along. */
async function glide(target, { step = 6, to = 'bottom' } = {}) {
  await target.evaluate(async (el, { step, to }) => {
    const node = el === document.body ? document.scrollingElement : el;
    const end = to === 'bottom' ? node.scrollHeight - node.clientHeight : 0;
    const dir = end > node.scrollTop ? 1 : -1;
    while (dir * (end - node.scrollTop) > 1) { node.scrollTop += dir * step; await new Promise((r) => requestAnimationFrame(r)); }
  }, { step, to });
}

let triedWrong = false;
/** Landing → terms (read, accept) → verify. Returns once the server has routed the customer onward. */
async function enter() {
  await collectSound(); // a full page load starts a new sound recording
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
  const phone = page.getByLabel(/เบอร์โทรศัพท์มือถือ/);
  await phone.waitFor();
  await pause(1200);
  // Phone-only campaigns have no ID field.
  const id = page.getByLabel(/Brand ID \/ Customer ID|Nickname N8/);
  if (await id.count()) { await id.pressSequentially(brandId, { delay: 110 }); await pause(400); }
  if (flags.has('notfound') && !triedWrong) {
    triedWrong = true;
    await phone.pressSequentially('0899999999', { delay: 110 }); // belongs to no member
    await pause(800);
    await page.getByRole('button', { name: 'ตรวจสอบสิทธิ์' }).click();
    await page.getByTestId('verify-help').waitFor();
    await pause(4500);
    await phone.fill('');
    await pause(600);
  }
  await phone.pressSequentially(mobile, { delay: 110 });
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
  if (flags.has('mute')) {
    const toggle = page.getByTestId('sound-toggle');
    await toggle.click(); await pause(3000); // silence
    await toggle.click(); await pause(2500); // music again
  }
  await gift.hover().catch(() => {});
  await pause(700);
  await gift.click();
  await page.waitForURL(/\/opening$/, { timeout: 30000 });
  await tapCoupon();
  await page.locator('[data-testid="result-reference"], [data-testid="no-reward"]').first().waitFor();
  await pause(3500);
  await glide(page.locator('body'), { step: 3 });
  await pause(1500);
  await glide(page.locator('body'), { step: 8, to: 'top' });
  await pause(1200);
}

let ok = false;
const closedDone = new Error('done');
try {
  if (flags.has('closed')) {
    await page.goto(`${base}/c/${slug}`);
    await page.getByTestId('campaign-state').waitFor();
    await pause(4000);
    await glide(page.locator('body'), { step: 3 });
    await pause(2500);
    ok = true;
    throw closedDone;
  }
  await enter();
  if (/\/coupon$/.test(page.url())) await tapCoupon(); // a draw from an earlier visit whose coupon was never opened
  if (/\/result$/.test(page.url())) {
    // Either a committed result that was never shown (recovered first) or no chance left: show it, continue only if allowed.
    await page.locator('[data-testid="result-reference"], [data-testid="no-reward"]').first().waitFor();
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
  if (flags.has('rejoin')) {
    // Leave and come back later: the member is shown the earlier result, not a new box.
    await page.getByRole('button', { name: 'กลับหน้าหลัก' }).click();
    await pause(2000);
    await ctx.clearCookies();
    await enter();
    await page.waitForURL(/\/result$/, { timeout: 15000 });
    await page.locator('[data-testid="result-reference"], [data-testid="no-reward"]').first().waitFor();
    await pause(4000);
    await glide(page.locator('body'), { step: 3 });
    await pause(2500);
  }
  ok = true;
} catch (e) {
  if (e !== closedDone) throw e;
} finally {
  const video = page.video();
  await collectSound();
  await ctx.close(); // finalises the recording
  await browser.close();
  if (video) {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    if (soundPieces.length) {
      const args = ['-y', '-loglevel', 'error', '-i', await video.path()];
      const filters = [];
      soundPieces.forEach((p, i) => {
        const a = path.join(tmp, `audio-${i}.webm`);
        fs.writeFileSync(a, Buffer.from(p.data, 'base64'));
        args.push('-i', a);
        filters.push(`[${i + 1}:a]adelay=${Math.max(0, p.at - videoStartedAt)}:all=1[a${i}]`);
      });
      filters.push(`${soundPieces.map((_, i) => `[a${i}]`).join('')}amix=inputs=${soundPieces.length}:normalize=0[out]`);
      execFileSync(ffmpeg, [...args, '-filter_complex', filters.join(';'), '-map', '0:v', '-map', '[out]', '-c:v', 'copy', '-c:a', 'libopus', '-b:a', '96k', path.resolve(out)]);
      console.log(`sound added (${soundPieces.length} piece(s))`);
    } else {
      if (ffmpeg) console.log('no sound was captured: video is silent');
      fs.copyFileSync(await video.path(), out);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(ok ? `recorded ${out}` : `flow did not finish — partial recording at ${out}`);
if (!ok) process.exitCode = 1;
