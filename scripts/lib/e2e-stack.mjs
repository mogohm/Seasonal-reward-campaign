// Test stack for Playwright: disposable REAL PostgreSQL + migrations + synthetic E2E seed, then
//   production target  -> http://localhost:3100  (next start, .next)
//   isolated demo      -> http://localhost:3200  (next start, .next-demo; receives NO database settings)
// Build both targets first (npm run build && npm run demo:build). Everything here is local and synthetic.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { ROOT, startEmbedded, migrate } from './pg-local.mjs';

export const PROD_PORT = Number(process.env.E2E_PROD_PORT ?? 3100);
export const DEMO_PORT = Number(process.env.E2E_DEMO_PORT ?? 3200);

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const portBusy = (port) => new Promise((resolve) => {
  const c = net.connect({ port, host: '127.0.0.1' });
  c.once('connect', () => { c.destroy(); resolve(true); });
  c.once('error', () => resolve(false));
});
async function waitFor(url, ms = 120_000) {
  const end = Date.now() + ms;
  for (;;) {
    try { const r = await fetch(url); if (r.ok) return; } catch { /* not up yet */ }
    if (Date.now() > end) throw new Error(`timeout waiting for ${url}`);
    await new Promise((r) => setTimeout(r, 400));
  }
}

/** Starts everything and resolves with an async stop() that shuts the stack down cleanly. */
export async function startStack({ log = console.log } = {}) {
  for (const d of ['.next/BUILD_ID', '.next-demo/BUILD_ID']) if (!fs.existsSync(path.join(ROOT, d))) throw new Error(`missing ${d} — run "npm run build && npm run demo:build" first`);
  for (const p of [PROD_PORT, DEMO_PORT]) if (await portBusy(p)) throw new Error(`port ${p} is already in use — stop the other process or set E2E_PROD_PORT / E2E_DEMO_PORT`);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'src-e2e-pg-'));
  const pgPort = await freePort();
  const { server, url } = await startEmbedded({ port: pgPort, dir, persistent: false, database: 'seasonal_e2e' });
  const children = [];
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    for (const c of children) c.kill();
    await new Promise((r) => setTimeout(r, 500)); // let the app servers release their connections
    await server.stop().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  };
  try {
    await migrate(url);
    // Fixed, clearly synthetic test credentials (overridable). They exist only in this disposable database.
    const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? 'e2e-only-Password-0001';
    const demoCode = process.env.E2E_DEMO_CODE ?? 'e2e-only-demo-code-0001';
    const base = { ...process.env, NODE_ENV: 'production' };
    const prodEnv = {
      ...base, APP_ENV: 'test', DATABASE_URL: url, AUTH_SECRET: crypto.randomBytes(32).toString('hex'), APP_BASE_URL: `http://localhost:${PROD_PORT}`,
      // Browser tests share one IP: lift the abuse limits here. Rate limiting itself is covered by integration test T05.
      VERIFY_RATE_IP_MAX: '100000', VERIFY_RATE_SESSION_MAX: '100000', VERIFY_RATE_IDENTIFIER_MAX: '100000', LOGIN_RATE_IP_MAX: '100000', LOGIN_RATE_SUBJECT_MAX: '100000', DRAW_RATE_SESSION_MAX: '100000',
      ...(process.env.E2E_DB_POOL_MAX ? { DB_POOL_MAX: process.env.E2E_DB_POOL_MAX } : {}),
      // Tests must never write to the real marketing sheet: blank values stop .env.local from supplying them.
      SHEET_WEBHOOK_URL: '', SHEET_WEBHOOK_SECRET: '',
    };
    delete prodEnv.DEMO_ACCESS_CODE; delete prodEnv.DEMO_AUTH_SECRET;
    const demoEnv = { ...base, APP_TARGET: 'demo', DEMO_AUTH_SECRET: crypto.randomBytes(32).toString('hex'), DEMO_ACCESS_CODE: demoCode, DEMO_INSECURE_COOKIE: '1', DEMO_LOGIN_MAX_PER_MIN: '1000' };
    delete demoEnv.DATABASE_URL; delete demoEnv.AUTH_SECRET; // isolation: the demo never sees production settings

    const seed = spawnSync(process.execPath, ['--conditions=react-server', '--import', 'tsx', 'scripts/seed.ts'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'], env: { ...prodEnv, NODE_ENV: 'development', SEED_E2E: '1', SEED_ADMIN_PASSWORD: adminPassword } });
    if (seed.status !== 0) throw new Error(`seed failed with exit code ${seed.status}`);

    const nextBin = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
    const quiet = process.env.E2E_SERVER_LOGS === '1' ? 'inherit' : 'ignore';
    children.push(
      spawn(process.execPath, [nextBin, 'start', '-p', String(PROD_PORT)], { cwd: ROOT, stdio: ['ignore', quiet, 'inherit'], env: prodEnv }),
      spawn(process.execPath, [nextBin, 'start', '-p', String(DEMO_PORT)], { cwd: ROOT, stdio: ['ignore', quiet, 'inherit'], env: demoEnv }),
    );
    await Promise.all([waitFor(`http://localhost:${PROD_PORT}/api/health`), waitFor(`http://localhost:${DEMO_PORT}/api/demo/health`)]);
    log(`[e2e] production target :${PROD_PORT}, demo target :${DEMO_PORT}, postgres :${pgPort}`);
    return { stop, databaseUrl: url, prodUrl: `http://localhost:${PROD_PORT}`, demoUrl: `http://localhost:${DEMO_PORT}` };
  } catch (e) { await stop(); throw e; }
}
