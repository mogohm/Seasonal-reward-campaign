// Exploratory local load test (T40 is NOT signed off by this: there is no approved peak-concurrency target yet — D09).
// Drives the BUILT production target over HTTP against a disposable PostgreSQL with synthetic customers:
//   each virtual user: GET terms → POST terms → POST verify → GET me → POST draw → GET results
// Stock is deliberately smaller than the number of users, so the run also exercises exhaustion under load.
// Afterwards the database is checked for integrity (no negative stock, no duplicate chance, issued == coupons).
// Usage: node scripts/load-test.mjs [users=600] [concurrency=50,100,200]
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { startStack } from './lib/e2e-stack.mjs';
import { ROOT } from './lib/pg-local.mjs';

const USERS = Number(process.argv[2] ?? 600);
const LEVELS = String(process.argv[3] ?? '50,100,200').split(',').map(Number);
const H = { 'x-requested-with': 'fetch', 'content-type': 'application/json' };
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'e2e-only-Password-0001';
process.env.E2E_DB_POOL_MAX ??= '20';

const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]) : 0; };
class Client {
  constructor(base) { this.base = base; this.cookies = new Map(); }
  async call(method, url, body, extra = {}) {
    const t0 = performance.now();
    const res = await fetch(this.base + url, { method, headers: { ...H, ...extra, cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.cookies.set(kv.slice(0, i), kv.slice(i + 1)); }
    const json = await res.json().catch(() => null);
    return { status: res.status, json, ms: performance.now() - t0 };
  }
}

const stack = await startStack({ log: () => {} });
const report = { date: new Date().toISOString(), node: process.version, users: USERS, levels: [], integrity: {}, note: 'Local single machine, app + DB + load generator on the same host. Informational only; no approved peak target (D09).' };
let failed = false;
try {
  const base = stack.prodUrl;
  // --- arrange through the real admin API: import synthetic customers, keep total stock below the number of users
  const admin = new Client(base);
  if ((await admin.call('POST', '/api/v1/admin/auth/login', { subject: 'owner@local.test', password: PASSWORD })).status !== 200) throw new Error('admin login failed');
  const me = await admin.call('GET', '/api/v1/admin/auth/me');
  const cid = me.json.data.campaigns.find((c) => c.slug === 'christmas-mock').id;
  const total = USERS * LEVELS.length;
  const lines = ['Brand ID,Registered Mobile,Total Chances'];
  for (let i = 1; i <= total; i++) lines.push(`LOAD${String(i).padStart(6, '0')},09${String(10000000 + i)},1`);
  const form = new FormData();
  form.append('files', new Blob([lines.join('\n')], { type: 'text/csv' }), 'load-customers.csv');
  const t0 = performance.now();
  const pre = await fetch(`${base}/api/v1/admin/campaigns/${cid}/imports/preview`, { method: 'POST', headers: { 'x-requested-with': 'fetch', cookie: [...admin.cookies].map(([k, v]) => `${k}=${v}`).join('; ') }, body: form });
  const preJson = await pre.json();
  if (pre.status !== 200) throw new Error(`import preview failed: ${JSON.stringify(preJson).slice(0, 300)}`);
  const commit = await admin.call('POST', `/api/v1/admin/campaigns/${cid}/imports/${preJson.data.batchId}/commit`, { previewVersion: preJson.data.previewVersion });
  if (commit.status !== 200) throw new Error(`import commit failed: ${JSON.stringify(commit.json).slice(0, 300)}`);
  report.importMs = Math.round(performance.now() - t0);
  report.imported = total;

  const db = new pg.Client({ connectionString: stack.databaseUrl });
  await db.connect();
  const stockBefore = Number((await db.query('SELECT COALESCE(sum(stock_remaining),0) AS s FROM rewards WHERE campaign_id = $1', [cid])).rows[0].s);
  const drawsBefore = Number((await db.query('SELECT count(*) AS n FROM draws WHERE campaign_id = $1', [cid])).rows[0].n);

  // --- act
  let next = 0;
  for (const level of LEVELS) {
    const lat = { terms: [], accept: [], verify: [], me: [], draw: [], results: [] };
    const outcome = { coupon: 0, poolUnavailable: 0, other: 0, httpErrors: 0 };
    const ids = Array.from({ length: USERS }, () => ++next);
    const started = performance.now();
    let cursor = 0;
    const worker = async () => {
      for (;;) {
        const i = ids[cursor++];
        if (i === undefined) return;
        const c = new Client(base);
        const api = '/api/v1/campaigns/christmas-mock';
        try {
          const t = await c.call('GET', `${api}/terms`); lat.terms.push(t.ms);
          const a = await c.call('POST', `${api}/terms`, { version: t.json.data.version, accepted: true }); lat.accept.push(a.ms);
          const v = await c.call('POST', `${api}/verify`, { brandId: `LOAD${String(i).padStart(6, '0')}`, mobile: `09${String(10000000 + i)}` }); lat.verify.push(v.ms);
          if (v.status !== 200) { outcome.httpErrors++; continue; }
          const m = await c.call('GET', `${api}/me`); lat.me.push(m.ms);
          const d = await c.call('POST', `${api}/draw`, { intentId: m.json.data.intentId, giftId: (i % 6) + 1 }, { 'idempotency-key': `load-${i}-${'x'.repeat(16)}` }); lat.draw.push(d.ms);
          if (d.status === 200) outcome.coupon++;
          else if (d.json?.error?.code === 'POOL_UNAVAILABLE') outcome.poolUnavailable++;
          else { outcome.other++; if (d.status >= 500) outcome.httpErrors++; }
          const r = await c.call('GET', `${api}/results`); lat.results.push(r.ms);
        } catch { outcome.httpErrors++; }
      }
    };
    await Promise.all(Array.from({ length: level }, worker));
    const seconds = (performance.now() - started) / 1000;
    const row = { concurrency: level, users: USERS, seconds: Number(seconds.toFixed(1)), flowsPerSecond: Number((USERS / seconds).toFixed(1)), ...outcome,
      latencyMs: Object.fromEntries(Object.entries(lat).map(([k, v]) => [k, { p50: pct(v, 50), p95: pct(v, 95), p99: pct(v, 99), max: Math.round(Math.max(0, ...v)) }])) };
    report.levels.push(row);
    console.log(`concurrency ${level}: ${USERS} flows in ${row.seconds}s (${row.flowsPerSecond}/s) coupon=${outcome.coupon} poolUnavailable=${outcome.poolUnavailable} other=${outcome.other} errors=${outcome.httpErrors} | draw p50=${row.latencyMs.draw.p50}ms p95=${row.latencyMs.draw.p95}ms p99=${row.latencyMs.draw.p99}ms | verify p95=${row.latencyMs.verify.p95}ms`);
  }

  // --- assert integrity in the database
  const q = async (sql) => Number((await db.query(sql, [cid])).rows[0].n);
  const coupons = report.levels.reduce((s, l) => s + l.coupon, 0);
  const integrity = {
    stockBefore, couponsReportedByClients: coupons,
    newDrawRows: (await q('SELECT count(*) AS n FROM draws WHERE campaign_id = $1')) - drawsBefore,
    stockRemainingNow: await q('SELECT COALESCE(sum(stock_remaining),0) AS n FROM rewards WHERE campaign_id = $1'),
    negativeStockRows: await q('SELECT count(*) AS n FROM rewards WHERE campaign_id = $1 AND stock_remaining < 0'),
    overUsedEligibilities: await q('SELECT count(*) AS n FROM eligibilities WHERE campaign_id = $1 AND used_chances > total_chances'),
    duplicateChanceRows: await q('SELECT count(*) AS n FROM (SELECT customer_id, chance_no FROM draws WHERE campaign_id = $1 GROUP BY 1,2 HAVING count(*) > 1) x'),
    usedChancesVsDraws: (await q('SELECT COALESCE(sum(used_chances),0) AS n FROM eligibilities WHERE campaign_id = $1')) - (await q('SELECT count(*) AS n FROM draws WHERE campaign_id = $1')),
    serverErrors: report.levels.reduce((s, l) => s + l.httpErrors, 0),
  };
  integrity.stockDeltaEqualsCoupons = stockBefore - integrity.stockRemainingNow === integrity.newDrawRows && integrity.newDrawRows === coupons;
  report.integrity = integrity;
  await db.end();
  failed = !(integrity.stockDeltaEqualsCoupons && integrity.negativeStockRows === 0 && integrity.overUsedEligibilities === 0 && integrity.duplicateChanceRows === 0 && integrity.usedChancesVsDraws === 0 && integrity.serverErrors === 0);
  console.log('integrity:', JSON.stringify(integrity));
  console.log(failed ? 'LOAD RUN: INTEGRITY FAILED' : 'LOAD RUN: integrity OK (performance numbers are informational — no approved target)');
} catch (e) {
  failed = true;
  console.error('load test error:', e);
} finally {
  await stack.stop();
}
const out = path.join(ROOT, 'docs', 'evidence');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'load-test-result.json'), JSON.stringify(report, null, 2));
process.exit(failed ? 1 : 0);
