// Artifact isolation check (T33 / T44). Run after `npm run build` and `npm run demo:build`.
//   production artifact (.next): no demo routes, no forced-outcome code, no server internals in client chunks, no secrets
//   demo artifact (.next-demo): no production routes, no database/server code, no secrets
// Exits non-zero on any finding. Only files that would be deployed are scanned (dev/cache folders are skipped).
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const SKIP_DIRS = new Set(['cache', 'dev', 'types', 'diagnostics']);
const TEXT = /\.(js|mjs|cjs|json|html|rsc|txt|css|map|body|meta)$/;

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!(dir === path.join(root, '.next') || dir === path.join(root, '.next-demo')) || !SKIP_DIRS.has(e.name)) yield* walk(p); }
    else if (TEXT.test(e.name)) yield p;
  }
}

function localSecrets() {
  const out = [];
  for (const f of ['.env.local', '.env']) {
    const p = path.join(root, f);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = /^([A-Z0-9_]*(SECRET|CODE|PASSWORD|DATABASE_URL)[A-Z0-9_]*)=(.+)$/.exec(line.trim());
      if (m && m[3].length >= 12) out.push({ name: m[1], value: m[3] });
    }
  }
  return out;
}

const findings = [];
let scanned = 0;
function scan(dir, label, rules, onlyUnder = null) {
  const base = path.join(root, dir);
  if (!fs.existsSync(base)) { findings.push(`${label}: ${dir} not found — build it first`); return; }
  for (const file of walk(onlyUnder ? path.join(base, onlyUnder) : base)) {
    const text = fs.readFileSync(file, 'utf8');
    scanned += 1;
    for (const r of rules) if (text.includes(r.needle)) findings.push(`${label}: ${r.why} — "${r.show ?? r.needle}" in ${path.relative(root, file)}`);
  }
}
function routes(dir) {
  const p = path.join(root, dir, 'app-path-routes-manifest.json');
  return fs.existsSync(p) ? Object.values(JSON.parse(fs.readFileSync(p, 'utf8'))) : null;
}

const secrets = localSecrets().map((s) => ({ needle: s.value, show: `value of ${s.name}`, why: 'secret value embedded in artifact' }));

// ---- production artifact ----
scan('.next', 'production', [
  { needle: 'DEMO_FORCED_OUTCOME', why: 'demo forced-outcome module bundled' },
  { needle: 'demo-forced', why: 'demo studio control bundled' },
  { needle: 'Demo Studio', why: 'demo studio UI bundled' },
  { needle: 'DEMO_ACCESS_CODE', why: 'demo auth bundled' },
  { needle: 'src_demo', why: 'demo session cookie code bundled' },
  ...secrets,
]);
// Client-delivered chunks must not carry draw internals or server code.
scan('.next', 'production client chunks', [
  { needle: 'stock_remaining', why: 'server SQL / stock internals in client bundle' },
  { needle: 'no_reward_weight', why: 'draw weights in client bundle' },
  { needle: 'FOR UPDATE', why: 'server SQL in client bundle' },
  { needle: 'DATABASE_URL', why: 'server env in client bundle' },
  { needle: 'AUTH_SECRET', why: 'server env in client bundle' },
  { needle: 'randomInt', why: 'reward selection code in client bundle' },
], 'static');
const prodRoutes = routes('.next');
if (!prodRoutes) findings.push('production: route manifest missing');
else {
  for (const r of prodRoutes) if (/demo/i.test(r)) findings.push(`production: demo route present: ${r}`);
  if (!prodRoutes.includes('/api/v1/campaigns/[slug]/draw')) findings.push('production: expected draw route missing (manifest not read correctly?)');
}

// ---- demo artifact ----
scan('.next-demo', 'demo', [
  { needle: 'FOR UPDATE', why: 'database code bundled' },
  { needle: 'stock_remaining', why: 'database code bundled' },
  { needle: 'admin_sessions', why: 'admin auth code bundled' },
  { needle: 'terms_acceptances', why: 'customer session/terms code bundled' },
  { needle: 'DATABASE_URL', why: 'database configuration referenced' },
  { needle: 'new Pool(', why: 'database pool bundled' },
  ...secrets,
]);
const demoRoutes = routes('.next-demo');
if (!demoRoutes) findings.push('demo: route manifest missing');
else {
  for (const r of demoRoutes) if (/^\/(api\/v1|admin|c)(\/|$)/.test(r)) findings.push(`demo: production route present: ${r}`);
  if (!demoRoutes.includes('/api/demo/login')) findings.push('demo: expected demo login route missing (manifest not read correctly?)');
}

console.log(`scanned ${scanned} files`);
console.log(`production routes: ${prodRoutes?.length ?? 0}, demo routes: ${demoRoutes?.length ?? 0} (${demoRoutes?.join(', ') ?? ''})`);
if (findings.length) { console.error(`ARTIFACT CHECK FAILED (${findings.length}):\n- ${findings.join('\n- ')}`); process.exit(1); }
console.log('ARTIFACT CHECK PASSED: no demo code/routes in production artifact, no database code/production routes in demo artifact, no local secret values in either.');
