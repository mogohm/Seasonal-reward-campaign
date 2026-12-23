// LOCAL ONLY. Records every customer case of the N8 campaign on the local dev site and joins them into ONE video
// with sound and a title card before each case. Uses fabricated members (scripts/n8-video-prep.ts members) and the
// real server draw; the wanted outcome is reached by changing the local mock campaign's settings for a moment.
// Usage: FFMPEG=<path to ffmpeg> node scripts/record-n8-cases.mjs [baseUrl] [outFile.mp4] [width] [height] [firstMember]
import { chromium } from '@playwright/test';
import { spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const [base = 'http://localhost:3000', out = 'docs/video/n8-secret-santa-all-cases-mobile.mp4', w = '390', h = '844', first = '1'] = process.argv.slice(2);
const ffmpeg = process.env.FFMPEG;
if (!ffmpeg) throw new Error('set FFMPEG to the ffmpeg program');
process.loadEnvFile('.env.local');
if (!['127.0.0.1', 'localhost', '::1'].includes(new URL(process.env.DATABASE_URL).hostname)) throw new Error('local database only');
const SLUG = 'n8th-secret-santa';
const work = fs.mkdtempSync(path.join(path.dirname(path.resolve(out)), '.cases-'));
const member = (i) => { const n = Number(first) + i; return [`videoFan${String(n).padStart(2, '0')}`, `08440${String(n).padStart(5, '0')}`]; };

// [title, sub-title, prep command, recorder flags]
const CASES = [
  ['เคส 1', 'ได้รางวัล 100฿', ['win', '100'], 'fresh'],
  ['เคส 2', 'ได้รางวัลใหญ่ 10,000฿', ['win', '10,000'], 'fresh'],
  ['เคส 3', 'ไม่ได้รางวัล\n(ลองปิด–เปิดเสียง)', ['lose'], 'fresh+mute'],
  ['เคส 4', 'กรอกเบอร์ผิด: ไม่พบข้อมูลสมาชิก\nแล้วกรอกใหม่ให้ถูก', ['lose'], 'fresh+notfound'],
  ['เคส 5', 'ผู้ได้รางวัลกลับเข้ามาอีกครั้ง\nเห็นคูปองเดิม', ['win', '200'], 'fresh+rejoin'],
  ['เคส 6', 'ผู้ไม่ได้รางวัลกลับเข้ามาอีกครั้ง', ['lose'], 'fresh+rejoin'],
  ['เคส 7', 'กิจกรรมยังไม่เริ่ม', ['notstarted'], 'closed'],
  ['เคส 8', 'กิจกรรมสิ้นสุดแล้ว', ['ended'], 'closed'],
];

const node = (args, env = {}) => {
  const r = spawnSync(process.execPath, args, { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`failed: ${args.slice(-4).join(' ')}`);
};
const prep = (...a) => node(['--conditions=react-server', '--import', 'tsx', 'scripts/n8-video-prep.ts', ...a]);
const ENC = ['-r', '25', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2'];
const SILENCE = ['-f', 'lavfi', '-t', '900', '-i', 'anullsrc=r=48000:cl=stereo'];
const hasSound = (f) => /Audio:/.test(spawnSync(ffmpeg, ['-hide_banner', '-i', f], { encoding: 'utf8' }).stderr);

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
// Video draws are not real entries: keep them out of the marketing sheet while recording.
const sync = (await db.query(`SELECT config->'sheetSync' AS v FROM campaigns WHERE slug = $1`, [SLUG])).rows[0]?.v ?? false;
const setSync = (v) => db.query(`UPDATE campaigns SET config = jsonb_set(config, '{sheetSync}', $2::jsonb) WHERE slug = $1`, [SLUG, JSON.stringify(v)]);

const parts = [];
try {
  await setSync(false);
  // Title cards: drawn by the browser so Thai text is shaped correctly.
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) } });
  const card = async (file, title, sub) => {
    await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-content:center;gap:18px;text-align:center;background:#f6efe2;color:#1f3a2d;font-family:'Leelawadee UI',Tahoma,sans-serif;padding:0 28px">
      <div style="font-size:20px;letter-spacing:.12em;color:#9a6a2f">N8TH SECRET SANTA</div>
      <div style="font-size:44px;font-weight:700">${title}</div>
      <div style="font-size:24px;line-height:1.5;white-space:pre-line">${sub}</div></body>`);
    await page.screenshot({ path: file });
  };
  await card(path.join(work, 'card-00.png'), 'วิดีโอทุกเคส', 'ฝั่งลูกค้า • ข้อมูลตัวอย่าง\nสมาชิกในวิดีโอเป็นข้อมูลปลอม');
  for (let i = 0; i < CASES.length; i++) await card(path.join(work, `card-${i + 1}.png`), CASES[i][0], CASES[i][1]);
  await browser.close();
  const cardClip = (png, mp4, secs) => execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-loop', '1', '-t', String(secs), '-i', png, ...SILENCE, '-map', '0:v', '-map', '1:a', '-shortest', ...ENC, mp4]);
  cardClip(path.join(work, 'card-00.png'), path.join(work, 'p-000.mp4'), 3);
  parts.push('p-000.mp4');

  for (let i = 0; i < CASES.length; i++) {
    const [title, sub, prepArgs, flags] = CASES[i];
    console.log(`--- ${title}: ${sub.replace(/\n/g, ' ')}`);
    prep(...prepArgs);
    const [nick, phone] = member(i);
    const raw = path.join(work, `case-${i + 1}.webm`);
    node(['scripts/record-customer-video.mjs', base, raw, w, h, nick, phone, SLUG, flags]);
    cardClip(path.join(work, `card-${i + 1}.png`), path.join(work, `p-${i + 1}a.mp4`), 2.5);
    const clip = path.join(work, `p-${i + 1}b.mp4`);
    if (hasSound(raw)) execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', raw, ...SILENCE, '-filter_complex', '[0:a][1:a]amix=inputs=2:duration=longest:normalize=0[a]', '-map', '0:v', '-map', '[a]', '-shortest', ...ENC, clip]);
    else execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', raw, ...SILENCE, '-map', '0:v', '-map', '1:a', '-shortest', ...ENC, clip]);
    parts.push(`p-${i + 1}a.mp4`, `p-${i + 1}b.mp4`);
  }
  fs.writeFileSync(path.join(work, 'list.txt'), parts.map((p) => `file '${p}'`).join('\n'));
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(work, 'list.txt'), '-c', 'copy', '-movflags', '+faststart', path.resolve(out)]);
  console.log(`recorded ${out}`);
} finally {
  prep('restore');
  await setSync(sync);
  await db.end();
  if (process.env.KEEP_PARTS !== '1') fs.rmSync(work, { recursive: true, force: true });
}
