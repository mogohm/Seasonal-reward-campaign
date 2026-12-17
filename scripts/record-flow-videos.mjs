// Records the customer-flow videos (V4: seven steps, mandatory opening, mystery coupon tap) against the disposable Playwright stack (throwaway PostgreSQL + production
// build on :3100, synthetic E2E customers only). Needs `npm run build` and `npm run demo:build` first.
// Usage: node scripts/record-flow-videos.mjs [outDir]
import { execFileSync } from 'node:child_process';
import { PROD_PORT, startStack } from './lib/e2e-stack.mjs';

const out = process.argv[2] ?? 'docs/video';
const base = `http://localhost:${PROD_PORT}`;
const id = (i) => [`E2E${String(i).padStart(4, '0')}`, `08110${String(i).padStart(5, '0')}`];
const stack = await startStack();
let failed = false;
try {
  for (const [file, w, h, n, mode] of [
    ['customer-flow-mobile-390x844.webm', 390, 844, 133, 'fresh'],
    ['customer-flow-desktop-1440x900.webm', 1440, 900, 134, 'fresh'],
    ['customer-flow-returning-mobile-390x844.webm', 390, 844, 136, 'returning'], // E2E0136 has 2 chances
  ]) {
    try { execFileSync(process.execPath, ['scripts/record-customer-video.mjs', base, `${out}/${file}`, String(w), String(h), ...id(n), 'christmas-mock', mode], { stdio: 'inherit' }); }
    catch { failed = true; }
  }
} finally { await stack.stop(); }
process.exit(failed ? 1 : 0);
