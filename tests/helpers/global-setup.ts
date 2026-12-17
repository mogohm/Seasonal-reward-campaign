// Boots a disposable REAL PostgreSQL server for the test run and applies the migrations.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error plain ESM helper shared with scripts
import { startEmbedded, migrate } from '../../scripts/lib/pg-local.mjs';

export default async function setup() {
  if (process.env.VITEST_SKIP_DB === '1') return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'src-test-pg-'));
  const port = 54400 + Math.floor(Math.random() * 400);
  const { server, url } = await startEmbedded({ port, dir, persistent: false, database: 'seasonal_test' });
  await migrate(url);
  process.env.DATABASE_URL = url;
  process.env.AUTH_SECRET = 'test-only-secret-test-only-secret-0123456789';
  process.env.APP_ENV = 'test';
  process.env.LOG_SILENT = '1';
  process.env.DB_POOL_MAX = '40';
  return async () => {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  };
}
