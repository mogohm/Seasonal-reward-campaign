// Runs before `next build` on the hosting platform (see vercel.json). Does nothing unless this is a production
// build AND a human operator has set the approval flags in the platform's settings:
//   ALLOW_REMOTE_MIGRATE=I_HAVE_APPROVAL  -> apply db/migrations (additive, recorded in schema_migrations)
//   ALLOW_REMOTE_SETUP=I_HAVE_APPROVAL + SETUP_ADMIN_EMAIL + SETUP_ADMIN_PASSWORD -> scripts/setup-first-run.ts
//   ... + SETUP_TEST_CAMPAIGN=1 (and APP_ENV not production) -> scripts/setup-test-campaign.ts
// The database address never leaves the platform. Nothing is printed except step names.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import pg from 'pg';

if (process.env.VERCEL_ENV !== 'production') { console.log('[deploy-prepare] not a production build — skipped'); process.exit(0); }
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) { console.log('[deploy-prepare] no DATABASE_URL — skipped'); process.exit(0); }

// Where the database lives, so the functions can be placed next to it (vercel.json "regions"). Only the cloud region
// label and whether the pooled address is in use are printed: never the host, user or password.
try {
  const runtimeHost = new URL(process.env.DATABASE_URL ?? url).hostname;
  const region = /\.([a-z]{2}-[a-z]+-\d)\./.exec(runtimeHost)?.[1] ?? 'unknown';
  console.log(`[deploy-prepare] database region: ${region}; pooled address at runtime: ${runtimeHost.includes('-pooler') ? 'yes' : 'no'}`);
} catch { console.log('[deploy-prepare] database region: unreadable'); }

if (process.env.ALLOW_REMOTE_MIGRATE === 'I_HAVE_APPROVAL') {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const enc = (await c.query('SHOW server_encoding')).rows[0].server_encoding;
    if (enc !== 'UTF8') throw new Error(`database encoding is ${enc}; UTF8 is required`);
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const dir = path.resolve('db/migrations');
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
      if ((await c.query('SELECT 1 FROM schema_migrations WHERE name = $1', [f])).rowCount) continue;
      try { await c.query(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw new Error(`migration ${f} failed: ${e.message}`); }
      await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
      console.log(`[deploy-prepare] applied ${f}`);
    }
    console.log('[deploy-prepare] migrations up to date');
  } finally { await c.end(); }
} else console.log('[deploy-prepare] migrations not approved — skipped');

if (process.env.ALLOW_REMOTE_SETUP === 'I_HAVE_APPROVAL' && process.env.SETUP_ADMIN_EMAIL) {
  const r = spawnSync(process.execPath, ['--conditions=react-server', '--import', 'tsx', 'scripts/setup-first-run.ts'], { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } });
  if (r.status !== 0) process.exit(r.status ?? 1);
} else console.log('[deploy-prepare] first-run set-up not requested — skipped');

// Optional click-through test campaign with fabricated numbers (the script itself refuses when APP_ENV=production).
if (process.env.ALLOW_REMOTE_SETUP === 'I_HAVE_APPROVAL' && process.env.SETUP_TEST_CAMPAIGN === '1' && process.env.APP_ENV !== 'production' && process.env.SETUP_ADMIN_EMAIL) {
  const r = spawnSync(process.execPath, ['--conditions=react-server', '--import', 'tsx', 'scripts/setup-test-campaign.ts'], { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
