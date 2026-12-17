// Local/test PostgreSQL helpers. Uses real PostgreSQL binaries (embedded-postgres), not an emulator.
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

export function isLocalUrl(url) {
  try { return LOCAL_HOSTS.has(new URL(url).hostname); } catch { return false; }
}

export async function startEmbedded({ port, dir, persistent, database = 'seasonal', password }) {
  const pw = password ?? crypto.randomBytes(12).toString('hex');
  const fresh = !fs.existsSync(path.join(dir, 'PG_VERSION'));
  const server = new EmbeddedPostgres({
    databaseDir: dir, user: 'postgres', password: pw, port, persistent,
    // UTF8 is mandatory (Thai text). Without this, initdb on Windows picks the OS code page (e.g. WIN1252).
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-c', 'max_connections=200'],
    onLog() {}, onError() {},
  });
  if (fresh) await server.initialise();
  await server.start();
  const adminUrl = `postgres://postgres:${pw}@127.0.0.1:${port}/postgres`;
  const c = new pg.Client({ connectionString: adminUrl });
  await c.connect();
  const exists = await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
  if (!exists.rowCount) await c.query(`CREATE DATABASE ${database} ENCODING 'UTF8' TEMPLATE template0`);
  await c.end();
  return { server, url: `postgres://postgres:${pw}@127.0.0.1:${port}/${database}`, password: pw };
}

export async function migrate(url, { log = () => {} } = {}) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const enc = (await c.query('SHOW server_encoding')).rows[0].server_encoding;
    if (enc !== 'UTF8') throw new Error(`database encoding is ${enc}; UTF8 is required (Thai text)`);
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const dir = path.join(ROOT, 'db', 'migrations');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const f of files) {
      const done = await c.query('SELECT 1 FROM schema_migrations WHERE name = $1', [f]);
      if (done.rowCount) continue;
      const sql = fs.readFileSync(path.join(dir, f), 'utf8');
      try { await c.query(sql); } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw new Error(`migration ${f} failed: ${e.message}`); }
      await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
      log(`applied ${f}`);
    }
  } finally { await c.end(); }
}

export function loadEnvLocal() {
  for (const f of ['.env.local', '.env']) {
    const p = path.join(ROOT, f);
    if (fs.existsSync(p)) { try { process.loadEnvFile(p); } catch { /* ignore */ } }
  }
}
