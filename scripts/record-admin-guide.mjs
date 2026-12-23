// LOCAL ONLY. Records a captioned walkthrough of the back office (video manual for admins) on the local dev site,
// signed in with the synthetic local owner account. Only fabricated members appear.
// Usage: FFMPEG=<path to ffmpeg> node scripts/record-admin-guide.mjs [baseUrl] [outFile.mp4] [width] [height]
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [base = 'http://localhost:3000', out = 'docs/video/n8-admin-guide-desktop.mp4', w = '1440', h = '900'] = process.argv.slice(2);
const ffmpeg = process.env.FFMPEG;
if (!ffmpeg) throw new Error('set FFMPEG to the ffmpeg program');
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(base)) throw new Error('local site only');
const password = /password for all accounts:\s*(\S+)/.exec(fs.readFileSync('.data/local-accounts.txt', 'utf8'))?.[1];
if (!password) throw new Error('local account file not found: run the seed');
const size = { width: Number(w), height: Number(h) };
const tmp = fs.mkdtempSync(path.join(path.dirname(path.resolve(out)), '.rec-'));

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: size, recordVideo: { dir: tmp, size }, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
const page = await ctx.newPage();
const pause = (ms) => page.waitForTimeout(ms);
/** Caption bar at the bottom of the screen: the "voice" of this manual. */
async function say(text, ms = 4500) {
  await page.evaluate((t) => {
    let el = document.getElementById('__guide');
    if (!el) {
      el = document.createElement('div'); el.id = '__guide';
      el.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:99999;max-width:1100px;padding:14px 26px;border-radius:14px;background:rgba(22,40,32,.94);color:#fff;font:600 22px/1.5 "Leelawadee UI",Tahoma,sans-serif;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.35);white-space:pre-line;pointer-events:none';
      document.body.appendChild(el);
    }
    el.textContent = t;
  }, text);
  await pause(ms);
}
async function scrollTo(y) { await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'smooth' }), y); await pause(900); }
const open = async (p) => { await page.goto(`${base}/admin${p}`, { waitUntil: 'networkidle' }); await pause(600); };
const tab = (name) => page.getByRole('tab', { name }).click();
const soft = (p) => p.catch(() => {});

let ok = false;
try {
  // 1. Sign in
  await page.goto(`${base}/admin`, { waitUntil: 'networkidle' });
  await page.waitForURL(/\/admin\/login$/);
  await say('คู่มือแอดมิน • N8TH Secret Santa\nเปิดหลังบ้านที่ ที่อยู่เว็บ ตามด้วย /admin', 4500);
  await say('1. เข้าสู่ระบบด้วยบัญชีและรหัสผ่านที่ได้รับ', 2500);
  await page.getByLabel('บัญชีผู้ใช้').pressSequentially('owner@local.test', { delay: 60 });
  await page.getByLabel('รหัสผ่าน').pressSequentially(password, { delay: 40 });
  await pause(600);
  await page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click();
  await page.waitForURL(/\/admin$/);
  await pause(800);

  // 2. Choose the campaign
  const pick = page.getByLabel('แคมเปญ', { exact: true });
  const value = await pick.locator('option', { hasText: 'n8th-secret-santa' }).getAttribute('value');
  await say('2. เลือกแคมเปญที่มุมบน: N8TH Secret Santa\nทุกหน้าจะแสดงข้อมูลของแคมเปญที่เลือก', 3500);
  await pick.selectOption(value);
  await pause(1500);

  // 3. Overview
  await say('3. ภาพรวม: จำนวนผู้เข้าร่วม การสุ่ม และรางวัลที่แจกไปแล้ว', 4500);
  await scrollTo(500);
  await say('ดูสต็อกคงเหลือของแต่ละรางวัล และการเข้าร่วมรายวันได้ที่นี่', 4500);
  await scrollTo(0);

  // 4. Members and import
  await open('/customers');
  await say('4. ลูกค้าและการนำเข้า: รายชื่อสมาชิกที่มีสิทธิ์เล่น\nค้นหาด้วย ID หรือเบอร์โทร (ต้องพิมพ์ให้ตรงทั้งหมด)', 5000);
  await tab('นำเข้าข้อมูล');
  await say('เพิ่มสมาชิก: ไปที่แท็บ "นำเข้าข้อมูล" แล้วเลือกไฟล์ .xlsx หรือ .csv\nไฟล์มีคอลัมน์เดียวพอ: phone (เบอร์โทรของสมาชิก)', 6000);
  const csv = path.join(tmp, 'new-members.csv');
  const stamp = String(Date.now()).slice(-4);
  fs.writeFileSync(csv, ['phone', ...[1, 2, 3].map((i) => `08455${stamp}${i}`)].join('\n')); // fabricated numbers
  await page.getByLabel('ไฟล์นำเข้า').setInputFiles(csv);
  await pause(1200);
  await page.getByRole('button', { name: 'อ่านไฟล์' }).click();
  await page.getByRole('heading', { name: '2. จับคู่คอลัมน์' }).waitFor({ timeout: 20000 });
  await scrollTo(300);
  await say('จับคู่คอลัมน์: ช่องเบอร์มือถือเลือก "phone"\nช่อง Brand ID ปล่อยเป็น "ไม่มีในไฟล์ (ใช้เบอร์โทรอย่างเดียว)" แล้วกด "ตรวจสอบข้อมูล"', 7000);
  await page.getByRole('button', { name: 'ตรวจสอบข้อมูล' }).click();
  await page.getByRole('heading', { name: '3. ตรวจสอบผลก่อนนำเข้า' }).waitFor({ timeout: 20000 });
  await scrollTo(400);
  await say('ระบบตรวจไฟล์ให้ก่อน: กี่รายเป็นรายใหม่ ซ้ำ หรือมีปัญหา\nยังไม่มีอะไรถูกบันทึกจนกว่าจะกดยืนยัน', 6000);
  const confirm = page.getByRole('button', { name: /ยืนยันนำเข้าลูกค้า/ });
  await confirm.scrollIntoViewIfNeeded();
  await say('ถ้าถูกต้อง กด "ยืนยันนำเข้าลูกค้า"', 2500);
  await confirm.click();
  await pause(2500);
  await say('นำเข้าเสร็จ สมาชิกกลุ่มนี้เข้าเล่นได้ทันที\nอัปไฟล์รายวันได้ทุกวัน เบอร์ที่มีอยู่แล้วจะไม่ถูกเพิ่มซ้ำ', 5000);

  // 5. Prizes
  await open('/rewards');
  await say('5. รางวัล: ตารางรางวัลทั้งหมด สต็อก และ "โอกาสจริง %" ต่อการสุ่ม 1 ครั้ง', 5500);
  await soft(page.getByRole('button', { name: 'แก้ไข' }).first().click());
  await pause(1000);
  await say('กด "แก้ไข" เพื่อปรับเรทได้ตลอดเวลา: ช่อง "น้ำหนัก" ยิ่งมากยิ่งออกบ่อย', 5500);
  await soft(page.getByText('เพดานจำนวนที่แจกได้ต่อวัน').scrollIntoViewIfNeeded());
  await say('"เริ่มปล่อยรางวัล" = วันที่รางวัลนี้เริ่มออกได้\n"เพดานต่อวัน" = วันหนึ่งออกได้ไม่เกินกี่ชิ้น (ใช้คุมรางวัลใหญ่)', 6500);
  await say('ติ๊ก "ล็อก" เพื่อหยุดปล่อยรางวัลนี้ชั่วคราว\nทุกการแก้ไขต้องกรอกเหตุผล และระบบบันทึกว่าใครแก้', 6000);
  await page.keyboard.press('Escape');
  await pause(500);

  // 6. Winners
  await open('/winners');
  await say('6. ผู้ได้รับรางวัล: ทุกการสุ่มพร้อมเลขอ้างอิง ID เบอร์โทร และผลที่ได้', 5000);
  await soft(page.getByTestId('sheet-sync').scrollIntoViewIfNeeded());
  await say('ระบบส่งทุกการสุ่มลง Google Sheet ให้เอง\nถ้ามีแถว "รอส่ง" ค้าง กด "ส่งแถวที่ค้างลงชีตตอนนี้"', 6000);
  await soft(page.getByRole('link', { name: /CSV สำรอง/ }).scrollIntoViewIfNeeded());
  await say('กด "ดาวน์โหลด CSV สำรอง" เพื่อเก็บสำเนาไว้เอง (คอลัมน์เดียวกับชีต)\nควรดาวน์โหลดเก็บทุกวัน', 6000);
  const row = page.locator('tbody tr.click').first();
  if (await row.isVisible().catch(() => false)) {
    await row.scrollIntoViewIfNeeded();
    await say('เมื่อลูกค้าทักมาแจ้งรางวัล: ค้นด้วยเลขอ้างอิงหรือเบอร์โทร แล้วกดที่แถว', 4500);
    await row.click();
    await pause(1200);
    await say('ตรวจว่าตรงกับลูกค้า แล้วอัปเดตสถานะการรับสิทธิ์\nภาพหน้าจอจากลูกค้าไม่ใช่หลักฐาน ให้ยึดข้อมูลในระบบ', 6500);
    await page.keyboard.press('Escape');
  }

  // 7. Settings
  await open('/settings');
  await say('7. ตั้งค่า: ชื่อแคมเปญ วันเริ่ม–วันสิ้นสุด และข้อความบนหน้าเว็บ', 5000);
  await soft(tab('เงื่อนไขและความเป็นส่วนตัว'));
  await pause(800);
  await say('แก้เงื่อนไข: เผยแพร่เป็นเวอร์ชันใหม่ ลูกค้าจะต้องกดยอมรับเวอร์ชันล่าสุด', 5000);
  await soft(tab('สิทธิ์และการสุ่ม'));
  await pause(800);
  await say('สิทธิ์และการสุ่ม: จำนวนสิทธิ์ต่อคน และน้ำหนักของผล "ไม่ได้รางวัล"', 5000);
  await soft(page.getByRole('tab', { name: /ความพร้อม/ }).click());
  await pause(800);
  await say('ความพร้อมและสถานะ: ระบบตรวจว่าตั้งค่าครบหรือยัง\nเปิด / หยุดชั่วคราว / ปิดแคมเปญได้จากหน้านี้', 6000);

  // 8. Access and audit
  await open('/access');
  await say('8. ผู้ใช้และประวัติ: เพิ่มบัญชีแอดมินและกำหนดสิทธิ์ของแต่ละคน', 5000);
  await scrollTo(600);
  await say('ประวัติการตรวจสอบ: ทุกการแก้ไข ส่งออก และเข้าดูข้อมูล ถูกบันทึกพร้อมชื่อและเวลา', 5500);
  await say('จบคู่มือแอดมิน', 2500);
  ok = true;
} finally {
  const video = page.video();
  await ctx.close();
  await browser.close();
  if (video) {
    execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', await video.path(), '-f', 'lavfi', '-t', '900', '-i', 'anullsrc=r=48000:cl=stereo', '-map', '0:v', '-map', '1:a', '-shortest',
      '-r', '25', '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', path.resolve(out)]);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(ok ? `recorded ${out}` : `walkthrough did not finish — partial recording at ${out}`);
if (!ok) process.exitCode = 1;
