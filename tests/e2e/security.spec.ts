import { expect, test, type APIRequestContext } from '@playwright/test';
import { adminLogin, campaignId, DEMO, HEADERS, identity, SLUG } from './helpers';

// HTTP-level security checks against the built production target (next start). One project is enough.
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop-chromium', 'API-level checks run once'); });

const api = (slug = SLUG) => `/api/v1/campaigns/${slug}`;
async function verified(request: APIRequestContext, i: number): Promise<void> {
  const terms = (await (await request.get(`${api()}/terms`)).json()) as { data: { version: string } };
  expect((await request.post(`${api()}/terms`, { headers: HEADERS, data: { version: terms.data.version, accepted: true } })).status()).toBe(200);
  const c = identity(i);
  expect((await request.post(`${api()}/verify`, { headers: HEADERS, data: { brandId: c.brandId, mobile: c.mobile } })).status()).toBe(200);
}

test('security headers and no-store on sensitive surfaces', async ({ request }) => {
  const page = await request.get(`/c/${SLUG}`);
  const h = page.headers();
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(h['content-security-policy']).toContain("default-src 'self'");
  expect(h['x-frame-options']).toBe('DENY');
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['referrer-policy']).toBe('no-referrer');
  expect(h['strict-transport-security']).toContain('max-age');
  expect(h['x-powered-by']).toBeUndefined();
  expect(h['cache-control']).toContain('no-store');
  expect((await request.get(api())).headers()['cache-control']).toContain('no-store');
});

test('public payloads never expose weights, stock or other draw internals', async ({ request }) => {
  const pub = await (await request.get(api())).text();
  const html = await (await request.get(`/c/${SLUG}`)).text();
  for (const body of [pub, html]) {
    for (const key of ['weight', 'stockRemaining', 'stock_remaining', 'stockTotal', 'noRewardWeight', 'redistribution', 'rewardMode', 'decisions', 'securityPolicy']) expect(body).not.toContain(key);
  }
  await verified(request, 61);
  const me = await (await request.get(`${api()}/me`)).text();
  for (const key of ['weight', 'stock', 'odds']) expect(me).not.toContain(key);
});

test('CSRF: mutations need the custom header and a same-origin Origin (T41)', async ({ request }) => {
  const body = { brandId: 'E2E0061', mobile: '0811000061' };
  expect((await request.post(`${api()}/verify`, { data: body })).status()).toBe(403);
  expect((await request.post(`${api()}/verify`, { headers: { ...HEADERS, origin: 'https://evil.example' }, data: body })).status()).toBe(403);
  expect((await request.post('/api/v1/admin/auth/login', { data: { subject: 'owner@local.test', password: 'x' } })).status()).toBe(403);
  expect((await request.post('/api/v1/admin/auth/login', { headers: { ...HEADERS, origin: 'https://evil.example' }, data: { subject: 'owner@local.test', password: 'x' } })).status()).toBe(403);
});

test('injection payloads are treated as data: generic refusal, never a server error (T41)', async ({ request }) => {
  const terms = (await (await request.get(`${api()}/terms`)).json()) as { data: { version: string } };
  expect((await request.post(`${api()}/terms`, { headers: HEADERS, data: { version: terms.data.version, accepted: true } })).status()).toBe(200);
  // Acceptance must be explicit: a missing or false flag is refused.
  expect((await request.post(`${api()}/terms`, { headers: HEADERS, data: { version: terms.data.version, accepted: false } })).status()).toBe(422);
  for (const brandId of ["' OR '1'='1", "E2E0061'; DROP TABLE customers;--", '<script>alert(1)</script>', '${7*7}', '../../etc/passwd', 'E2E0061\u0000']) {
    const r = await request.post(`${api()}/verify`, { headers: HEADERS, data: { brandId, mobile: "0811000061' OR 1=1--" } });
    expect(r.status(), brandId).toBe(422);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe('INVALID_VERIFICATION');
  }
  // Extra/unknown fields are rejected, oversized bodies are rejected, and the table is still there.
  expect((await request.post(`${api()}/verify`, { headers: HEADERS, data: { brandId: 'E2E0061', mobile: '0811000061', admin: true } })).status()).toBe(422);
  expect((await request.post(`${api()}/verify`, { headers: HEADERS, data: { brandId: 'x'.repeat(100_000), mobile: '1' } })).status()).toBeGreaterThanOrEqual(400);
  expect((await request.post(`${api()}/verify`, { headers: HEADERS, data: { brandId: 'E2E0061', mobile: '0811000061' } })).status()).toBe(200);
  expect((await request.get(`/api/v1/campaigns/${encodeURIComponent("x' OR '1'='1")}`)).status()).toBe(404);
});

test('draw API: needs a verified session, ignores client-chosen outcomes, replays instead of double-drawing (T11, T19, T33, T41)', async ({ request, playwright }) => {
  const anon = await playwright.request.newContext({ baseURL: 'http://localhost:3100' });
  const key = 'k'.repeat(24);
  const unauth = await anon.post(`${api()}/draw`, { headers: { ...HEADERS, 'idempotency-key': key }, data: { intentId: '00000000-0000-4000-8000-000000000000', giftId: 1 } });
  expect(unauth.status()).toBe(401);
  expect((await anon.get(`${api()}/results`)).status()).toBe(401);
  await anon.dispose();

  await verified(request, 62);
  const me = (await (await request.get(`${api()}/me`)).json()) as { data: { intentId: string; remaining: number } };
  expect(me.data.remaining).toBe(1);
  // Attempt to force a reward from the client: rejected by strict validation, nothing deducted.
  const forced = await request.post(`${api()}/draw`, { headers: { ...HEADERS, 'idempotency-key': key }, data: { intentId: me.data.intentId, giftId: 1, rewardId: 'mock-c', outcome: 'COUPON', forceReward: true } });
  expect(forced.status()).toBe(422);
  expect((await (await request.get(`${api()}/me`)).json() as { data: { remaining: number } }).data.remaining).toBe(1);
  // Same request sent 5 times in parallel: one allocation, identical reference.
  const sends = await Promise.all(Array.from({ length: 5 }, () => request.post(`${api()}/draw`, { headers: { ...HEADERS, 'idempotency-key': key }, data: { intentId: me.data.intentId, giftId: 1 } })));
  const refs = new Set<string>();
  for (const s of sends) { expect(s.status()).toBe(200); const body = (await s.json()) as { data: { draw: { reference: string }; result?: unknown } }; expect(body.data.result).toBeUndefined(); expect(JSON.stringify(body)).not.toMatch(/reward|outcome/i); refs.add(body.data.draw.reference); }
  expect(refs.size).toBe(1);
  // Sealed: the owner's own reads carry no reward until the coupon is revealed; the reveal is idempotent and owner-only.
  const sealedView = (await (await request.get(`${api()}/results`)).json()) as { data: { results: unknown[]; sealed: unknown[] } };
  expect(sealedView.data.results).toHaveLength(0);
  expect(sealedView.data.sealed).toHaveLength(1);
  expect((await request.get(`${api()}/results/${[...refs][0]}`)).status()).toBe(404);
  expect((await request.post(`${api()}/results/${[...refs][0]}/acknowledge`, { headers: HEADERS })).status()).toBe(409);
  const anon2 = await playwright.request.newContext({ baseURL: 'http://localhost:3100' });
  expect((await anon2.post(`${api()}/results/${[...refs][0]}/reveal`, { headers: HEADERS })).status()).toBe(401);
  await anon2.dispose();
  const reveals = await Promise.all(Array.from({ length: 4 }, () => request.post(`${api()}/results/${[...refs][0]}/reveal`, { headers: HEADERS })));
  const shown = new Set<string>();
  for (const r of reveals) { expect(r.status()).toBe(200); shown.add(JSON.stringify(((await r.json()) as { data: { result: unknown } }).data.result)); }
  expect(shown.size).toBe(1);
  const after = (await (await request.get(`${api()}/results`)).json()) as { data: { results: unknown[]; remaining: number } };
  expect(after.data.results).toHaveLength(1);
  expect(after.data.remaining).toBe(0);

  // Another customer's reference is not readable (IDOR).
  const other = await playwright.request.newContext({ baseURL: 'http://localhost:3100' });
  await verified(other, 63);
  expect((await other.get(`${api()}/results/${[...refs][0]}`)).status()).toBe(404);
  expect((await other.post(`${api()}/results/${[...refs][0]}/reveal`, { headers: HEADERS })).status()).toBe(404); // nor revealable
  await other.dispose();
});

test('admin API: authentication and server-side RBAC (T27, T31, T32)', async ({ playwright }) => {
  const ctx = (name: string) => playwright.request.newContext({ baseURL: 'http://localhost:3100' }).then(async (c) => { if (name) await adminLogin(c, name); return c; });
  const anon = await ctx('');
  expect((await anon.get('/api/v1/admin/auth/me')).status()).toBe(401);
  expect((await anon.get('/api/v1/admin/campaigns')).status()).toBe(401);
  const page = await anon.get('/admin', { maxRedirects: 0 });
  expect([302, 303, 307, 308]).toContain(page.status());
  expect(page.headers()['location']).toContain('/admin/login');
  const bad = await anon.post('/api/v1/admin/auth/login', { headers: HEADERS, data: { subject: 'owner@local.test', password: 'wrong-password-123' } });
  expect(bad.status()).toBe(401);

  const owner = await ctx('owner@local.test');
  const id = await campaignId(owner);
  const base = `/api/v1/admin/campaigns/${id}`;
  expect((await anon.get(`${base}/winners`)).status()).toBe(401);

  const cs = await ctx('cs@local.test');
  const reward = { name: 'x', displayValue: 'x', conditions: 'x', weight: 1, stockTotal: 1, reason: 'e2e rbac probe' };
  expect((await cs.post(`${base}/rewards`, { headers: HEADERS, data: reward })).status()).toBe(403);
  expect((await cs.get(`${base}/rewards`)).status()).toBe(403);
  expect((await cs.get(`${base}/customers`)).status()).toBe(403);
  expect((await cs.get(`${base}/winners/export?format=csv`)).status()).toBe(403); // CS without EXPORTER
  expect((await cs.patch(`${base}/settings`, { headers: HEADERS, data: { expectedVersion: 1, changes: { status: 'ACTIVE' }, reason: 'e2e rbac probe' } })).status()).toBe(403);
  expect((await cs.post(`${base}/access`, { headers: HEADERS, data: { subject: 'cs@local.test', roles: ['OWNER'], reason: 'e2e self-escalation probe' } })).status()).toBe(403);

  const auditor = await ctx('auditor@local.test');
  expect((await auditor.get(`${base}/rewards`)).status()).toBe(200);
  expect((await auditor.post(`${base}/rewards`, { headers: HEADERS, data: reward })).status()).toBe(403);
  expect((await auditor.get(`${base}/winners/export?format=csv`)).status()).toBe(403);

  const op = await ctx('operation@local.test');
  expect((await op.get(`${base}/winners/export?format=csv`)).status()).toBe(403);
  const opList = await (await op.get(`${base}/customers`)).text();
  expect(opList).not.toMatch(/"08\d{8}"/); // operation role sees masked numbers only

  // A campaign id the admin has no grant on (random uuid) is refused, not leaked.
  expect((await cs.get('/api/v1/admin/campaigns/7b0c1a52-3c4e-4c58-9f10-2f1c5a3b9d11/winners')).status()).toBe(403);

  // Winner list is masked for everyone; export works only with EXPORTER and is formula-safe text.
  const list = await (await cs.get(`${base}/winners`)).text();
  expect(list).not.toMatch(/"08\d{8}"/);
  const exporter = await ctx('cs-exporter@local.test');
  const csv = await exporter.get(`${base}/winners/export?format=csv`);
  expect(csv.status()).toBe(200);
  expect(csv.headers()['content-type']).toContain('text/csv');
  expect(csv.headers()['content-disposition']).toContain('attachment');
  expect(await csv.text()).toContain('Reference');
  const audit = await (await owner.get(`${base}/audit?action=WINNERS_EXPORTED`)).json() as { data: { items: { actor: string }[] } };
  expect(audit.data.items.some((a) => a.actor === 'cs-exporter@local.test')).toBe(true);
  const denied = await (await owner.get(`${base}/audit?action=ACCESS_DENIED`)).json() as { data: { items: unknown[] } };
  expect(denied.data.items.length).toBeGreaterThan(0);

  // Sign-out really ends the session.
  expect((await cs.post('/api/v1/admin/auth/logout', { headers: HEADERS })).status()).toBe(200);
  expect((await cs.get(`${base}/winners`)).status()).toBe(401);
  for (const c of [anon, owner, cs, auditor, op, exporter]) await c.dispose();
});

test('stored XSS: admin-entered copy is rendered as text (T41)', async ({ page, playwright }) => {
  const owner = await playwright.request.newContext({ baseURL: 'http://localhost:3100' });
  await adminLogin(owner, 'owner@local.test');
  const id = await campaignId(owner, 'newyear-sample');
  const s = (await (await owner.get(`/api/v1/admin/campaigns/${id}/settings`)).json()) as { data: { configVersion: number } };
  const payload = '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>';
  const r = await owner.patch(`/api/v1/admin/campaigns/${id}/settings`, { headers: HEADERS, data: { expectedVersion: s.data.configVersion, changes: { config: { copy: { tagline: payload } } }, reason: 'e2e xss probe' } });
  expect(r.status()).toBe(200);
  let dialog = false;
  page.on('dialog', () => { dialog = true; });
  await page.goto('/c/newyear-sample');
  await expect(page.locator('.cs-ribbon')).toHaveText(payload); // literal text, not markup
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  expect(dialog).toBe(false);
  // A javascript: CS URL and a remote logo are refused by server-side validation.
  const s2 = (await (await owner.get(`/api/v1/admin/campaigns/${id}/settings`)).json()) as { data: { configVersion: number } };
  for (const config of [{ csUrl: 'javascript:alert(1)' }, { csUrl: 'http://insecure.example' }, { brandLogo: 'https://evil.example/x.svg' }, { brandLogo: '/themes/../../etc/passwd.svg' }]) {
    const bad = await owner.patch(`/api/v1/admin/campaigns/${id}/settings`, { headers: HEADERS, data: { expectedVersion: s2.data.configVersion, changes: { config }, reason: 'e2e validation probe' } });
    expect(bad.status(), JSON.stringify(config)).toBe(422);
  }
  await owner.dispose();
});

test('environment isolation: no demo surface on production, no production surface on demo (T33, T44)', async ({ request, playwright }) => {
  for (const path of ['/api/demo/login', '/api/demo/health', '/demo', '/studio']) expect((await request.get(path)).status(), `prod ${path}`).toBe(404);
  expect((await request.post('/api/demo/login', { headers: HEADERS, data: { code: 'x' } })).status()).toBe(404);
  const demo = await playwright.request.newContext({ baseURL: DEMO });
  for (const path of ['/api/v1/campaigns/christmas-mock', '/api/health', '/admin', '/admin/login', `/c/${SLUG}`, '/api/v1/admin/auth/me']) expect((await demo.get(path)).status(), `demo ${path}`).toBe(404);
  expect((await demo.post(`/api/v1/campaigns/${SLUG}/draw`, { headers: HEADERS, data: {} })).status()).toBe(404);
  // The demo gate: no studio markup without a session; wrong code refused; CSRF header required.
  const gate = await (await demo.get('/')).text();
  expect(gate).toContain('Internal demo');
  expect(gate).not.toContain('demo-forced');
  expect((await demo.post('/api/demo/login', { headers: HEADERS, data: { code: 'wrong-code-wrong-code' } })).status()).toBe(401);
  expect((await demo.post('/api/demo/login', { data: { code: 'x' } })).status()).toBe(403);
  await demo.dispose();
});

test('before hydration, forms cannot leak field values into the URL (T35)', async ({ request }) => {
  // Server-rendered markup: submit is disabled and the form method is POST, so a tap before the script loads does nothing.
  for (const path of [`/c/${SLUG}/verify`, '/admin/login']) {
    const html = await (await request.get(path)).text();
    expect(html, path).toMatch(/<form[^>]*method="post"/i);
    expect(html, path).toMatch(/<button[^>]*type="submit"[^>]*disabled/i);
  }
});
