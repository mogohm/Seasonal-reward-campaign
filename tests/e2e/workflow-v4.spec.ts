import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { acceptTerms, coupon, expectNoHorizontalOverflow, gift, HEADERS, identity, open, openGift, SLUG, tapCoupon, verify, watchErrors } from './helpers';

// V4 festive theme + seven-step journey (docs/15–18), on top of the V3 workflow rules (docs/14). Real production target, real PostgreSQL.
// Scenario tests run once (desktop Chromium) on their own synthetic identities E2E0081–E2E0120.
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop-chromium', 'V4 scenarios run once; viewports are set per test'); });

const API = `/api/v1/campaigns/${SLUG}`;
const PROD = 'http://localhost:3100';
type Me = { status: string; remaining: number; intentId: string | null; pendingReference: string | null; hasHistory: boolean };
type Results = { results: { reference: string; chanceNo: number; acknowledged: boolean }[]; sealed: { reference: string; revealed: boolean }[]; remaining: number };
const me = async (page: Page): Promise<Me> => ((await (await page.request.get(`${API}/me`)).json()) as { data: Me }).data;
const results = async (page: Page): Promise<Results> => ((await (await page.request.get(`${API}/results`)).json()) as { data: Results }).data;
const reference = async (page: Page): Promise<string> => (await page.getByTestId('result-reference').textContent()) ?? '';
const seen = (page: Page) => page.locator('main[data-screen="result"][data-seen="true"]');

/** A later visit: new browser session (no cookies), terms and verification again. */
async function comeBack(page: Page, c: { brandId: string; mobile: string }): Promise<void> {
  await page.context().clearCookies();
  await acceptTerms(page);
  await verify(page, c);
}

test('fresh customer: exactly seven stages in order, one draw, no next-gift button (W01 fresh path)', async ({ page }) => {
  const errors = watchErrors(page);
  const c = identity(91);
  expect(c.chances).toBe(1);
  const steps: string[] = [];
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) { const s = new URL(f.url()).pathname.replace(`/c/${SLUG}`, '') || '/'; if (steps.at(-1) !== s) steps.push(s); } });
  await acceptTerms(page);
  await verify(page, c);
  await page.waitForURL(/\/gifts$/);
  await expect(page.getByRole('button', { name: 'ดูประวัติรางวัลเดิม' })).toHaveCount(0); // nothing to show yet
  await openGift(page, 3);
  await expect(seen(page)).toBeVisible();
  expect(steps).toEqual(['/', '/terms', '/verify', '/gifts', '/opening', '/coupon', '/result']);
  await expect(page.getByRole('button', { name: /เปิดกล่องถัดไป/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /ดูประวัติรางวัลทั้งหมด/ })).toHaveCount(0);
  const r = await results(page);
  expect(r.results).toHaveLength(1);
  expect(r.remaining).toBe(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('returning customer with a chance left starts at gift selection; history is a separate view (W01, W02, D06)', async ({ page }) => {
  const c = identity(84);
  expect(c.chances).toBe(2);
  await acceptTerms(page);
  await verify(page, c);
  await page.waitForURL(/\/gifts$/);
  await openGift(page, 1);
  const first = await reference(page);
  await expect(seen(page)).toBeVisible(); // the displayed result is acknowledged without pressing anything
  await expect(page.getByRole('button', { name: /เปิดกล่องถัดไป \(เหลือ 1 สิทธิ์\)/ })).toBeVisible();
  await page.getByRole('button', { name: 'กลับหน้าหลัก' }).click();

  // Later visit. Before V3 this landed on the old result; now the remaining chance leads to selection.
  await comeBack(page, c);
  await page.waitForURL(/\/gifts$/);
  await expect(page.getByTestId('remaining')).toContainText('1');
  const state = await me(page);
  expect(state).toMatchObject({ status: 'CAN_DRAW', remaining: 1, pendingReference: null, hasHistory: true });

  // History is one tap away and does not draw anything.
  await page.getByRole('button', { name: 'ดูประวัติรางวัลเดิม' }).click();
  await page.waitForURL(/\/result$/);
  await expect(page.getByRole('heading', { level: 1, name: 'ประวัติรางวัลของคุณ' })).toBeVisible();
  await expect(page.getByTestId('history').getByRole('button')).toHaveCount(1);
  await expect(page.getByTestId('history')).toContainText(first);
  expect((await results(page)).results).toHaveLength(1);
  await page.getByRole('button', { name: /กลับไปเลือกกล่อง/ }).click();
  await page.waitForURL(/\/gifts$/);

  await openGift(page, 5);
  await expect(seen(page)).toBeVisible();
  const second = await reference(page);
  expect(second).not.toBe(first);
  await expect(page.getByRole('button', { name: /เปิดกล่องถัดไป/ })).toHaveCount(0); // no chance left → no next-gift button
  // The main result is not pushed down by history any more; history opens on request, newest first.
  await expect(page.getByTestId('history')).toHaveCount(0);
  await page.getByRole('button', { name: /ดูประวัติรางวัลทั้งหมด/ }).click();
  const rows = page.getByTestId('history').getByRole('button');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('ครั้งที่ 2');
  await expect(rows.nth(0)).toContainText(second);
  await expect(rows.nth(1)).toContainText('ครั้งที่ 1');
  await rows.nth(1).click();
  await expect(page.getByTestId('result-reference')).toHaveText(first);

  const r = await results(page);
  expect(r.results.map((x) => x.chanceNo)).toEqual([2, 1]);
  expect(new Set(r.results.map((x) => x.reference)).size).toBe(2);
  expect(r.remaining).toBe(0);
});

test('exhausted customer lands on the existing result; gift page cannot draw; reference copy and CS action (W01, D06)', async ({ page, context }) => {
  const c = identity(87);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await acceptTerms(page);
  await verify(page, c);
  await page.waitForURL(/\/gifts$/);
  await openGift(page, 6);
  await expect(seen(page)).toBeVisible();
  const ref = await reference(page);

  await comeBack(page, c);
  await page.waitForURL(/\/result$/);
  await expect(page.getByTestId('result-reference')).toHaveText(ref);
  await expect(page.getByRole('button', { name: /เปิดกล่องถัดไป/ })).toHaveCount(0);
  await page.goto(`/c/${SLUG}/gifts`);
  await page.waitForURL(/\/result$/);
  await page.goto(`/c/${SLUG}/opening`);
  await page.waitForURL(/\/result$/);
  await page.goto(`/c/${SLUG}/coupon`); // no sealed coupon exists: the coupon screen has nothing to reveal
  await page.waitForURL(/\/result$/);
  const state = await me(page);
  expect(state).toMatchObject({ status: 'NO_CHANCES', remaining: 0, intentId: null });
  expect((await results(page)).results).toHaveLength(1);

  // Copy the reference: the clipboard gets exactly the server's reference; feedback is announced.
  await page.getByRole('button', { name: 'คัดลอก Reference ID' }).click();
  await expect(page.getByTestId('result-toast')).toHaveText(/คัดลอก.*แล้ว/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ref);
  // CS action: the mock campaign has no approved CS URL, so it must not link anywhere.
  await expect(page.locator('a[data-testid="cs-link"]')).toHaveCount(0);
  await page.getByTestId('cs-link').click();
  await expect(page.getByTestId('result-toast')).toContainText('CS URL');
  // Screenshot is not proof: the reference resolves only through the owner's session on the server.
  const own = await page.request.get(`${API}/results/${ref}`);
  expect(own.status()).toBe(200);
  await page.context().clearCookies();
  expect((await page.request.get(`${API}/results/${ref}`)).status()).toBe(401);
});

test('a committed draw that never reached the screen is recovered first; same key returns the same reference (recovery, idempotency)', async ({ page }) => {
  const c = identity(88);
  expect(c.chances).toBe(2);
  await acceptTerms(page);
  await verify(page, c);
  await page.waitForURL(/\/gifts$/);
  const before = await me(page);
  expect(before.status).toBe('CAN_DRAW');
  const key = 'v3recover'.padEnd(40, 'a');
  const draw = () => page.request.post(`${API}/draw`, { headers: { ...HEADERS, 'Idempotency-Key': key }, data: { intentId: before.intentId, giftId: 2 } });
  // The server commits; the customer's browser never shows the result (closed tab / lost connection).
  type Sealed = { data: { draw: { reference: string; revealed: boolean }; result?: unknown; replayed: boolean; remaining: number } };
  const a = (await (await draw()).json()) as Sealed;
  const b = (await (await draw()).json()) as Sealed;
  expect(a.data.result).toBeUndefined(); // the draw answer is an opaque handle: no reward before the coupon tap
  expect(JSON.stringify(a)).not.toMatch(/reward|outcome|displayValue/i);
  expect(a.data.replayed).toBe(false);
  expect(b.data.replayed).toBe(true); // same-key retry
  expect(b.data.draw.reference).toBe(a.data.draw.reference);
  expect(b.data.remaining).toBe(1);
  // A different key on the same intent (another tab) also returns the committed draw instead of a new one.
  const other = await page.request.post(`${API}/draw`, { headers: { ...HEADERS, 'Idempotency-Key': 'v3othertab'.padEnd(40, 'b') }, data: { intentId: before.intentId, giftId: 4 } });
  expect(((await other.json()) as Sealed).data.draw.reference).toBe(a.data.draw.reference);
  expect((await me(page)).status).toBe('REVEAL_PENDING');
  const sealedNow = await results(page);
  expect(sealedNow.results).toHaveLength(0);
  expect(sealedNow.sealed.map((s) => s.reference)).toEqual([a.data.draw.reference]);
  expect((await page.request.get(`${API}/results/${a.data.draw.reference}`)).status()).toBe(404); // sealed = not readable

  // Later visit: precedence 1 — back to that same sealed coupon, even though a chance is still left.
  await comeBack(page, c);
  await page.waitForURL(/\/coupon$/);
  await expect(coupon(page)).toBeVisible();
  await expect(page.getByTestId('voucher')).toHaveCount(0);
  // Reload while the coupon waits: still the same sealed coupon, nothing revealed, nothing drawn.
  await page.reload();
  await expect(coupon(page)).toBeVisible();
  expect((await me(page)).pendingReference).toBe(a.data.draw.reference);
  await tapCoupon(page);
  await expect(page.getByTestId('result-reference')).toHaveText(a.data.draw.reference);
  await expect(seen(page)).toBeVisible();
  // Reload after the reveal keeps the result; nothing new is drawn.
  await page.reload();
  await expect(page.getByTestId('result-reference')).toHaveText(a.data.draw.reference);
  expect((await results(page)).results).toHaveLength(1);

  // Now that it has been shown, the next visit goes to selection (precedence 2).
  await comeBack(page, c);
  await page.waitForURL(/\/gifts$/);
  await expect(page.getByTestId('remaining')).toContainText('1');
});

test('two tabs tapping different boxes at once commit one draw with one reference (multi-tab)', async ({ page, context }) => {
  const c = identity(89);
  await acceptTerms(page);
  await verify(page, c);
  await page.waitForURL(/\/gifts$/);
  const tab2 = await context.newPage();
  await open(tab2, `/c/${SLUG}/gifts`);
  await gift(page, 1).waitFor();
  await gift(tab2, 4).waitFor();
  await Promise.all([gift(page, 1).click(), gift(tab2, 4).click()]);
  // Both tabs hold the same sealed coupon; tapping it in both reveals the same committed result once.
  await tapCoupon(page);
  await tapCoupon(tab2);
  const r1 = await reference(page);
  expect(await reference(tab2)).toBe(r1);
  const r = await results(page);
  expect(r.results).toHaveLength(1);
  expect(r.remaining).toBe(0);
  await tab2.close();
});

test('reward pool unavailable keeps the chance; an expired session returns to the start (error states)', async ({ page }) => {
  const c = identity(90);
  await acceptTerms(page);
  await verify(page, c);
  await page.waitForURL(/\/gifts$/);
  // UI state for the server's POOL_UNAVAILABLE answer (the server rule itself is integration test T09).
  await page.route('**/api/v1/campaigns/*/draw', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'POOL_UNAVAILABLE', message: 'x' } }) }));
  await gift(page, 2).click();
  await expect(page.getByTestId('draw-error')).toContainText('สิทธิ์ของคุณยังคงอยู่');
  await page.unroute('**/api/v1/campaigns/*/draw');
  expect(await me(page)).toMatchObject({ status: 'CAN_DRAW', remaining: 1 });
  await expect(gift(page, 2)).toBeEnabled(); // may try again
  // Session gone (expired / cleared): the next action cannot draw and the customer is sent to the start.
  await page.context().clearCookies();
  await gift(page, 2).click();
  await page.waitForURL(new RegExp(`/c/${SLUG}$`));
  // After verifying again the chance is still there: nothing was consumed by the failures.
  await acceptTerms(page);
  await verify(page, c);
  await page.waitForURL(/\/gifts$/);
  await expect(page.getByTestId('remaining')).toContainText('1');
});

// ── Layout, hit areas, opening frames and evidence screenshots at the five V4 viewports ─────────────────────
const VIEWPORTS = [
  { w: 375, h: 812, id: 81, mobile: true }, { w: 390, h: 844, id: 82, mobile: true }, { w: 430, h: 932, id: 83, mobile: true },
  { w: 768, h: 1024, id: 85, mobile: false }, { w: 1440, h: 900, id: 86, mobile: false },
];
const OUT = path.resolve('artifacts', 'v4', 'screenshots');

// ── Text contrast measured on rendered pixels ───────────────────────────────────────────────────────────────
// For each text element: screenshot its box with the text hidden (= the real background, photo or gradient),
// then compare the computed text colour with every background pixel under the glyph area. "low" is the 5th-percentile ratio.
type Contrast = { screen: string; selector: string; px: number; bold: boolean; large: boolean; low: number; min: number; need: number };
async function measureContrast(page: Page, tool: Page, screen: string, selectors: string[]): Promise<Contrast[]> {
  const out: Contrast[] = [];
  for (const selector of selectors) {
    const loc = page.locator(selector).first();
    if (!(await loc.count())) throw new Error(`contrast target missing on ${screen}: ${selector}`);
    await loc.scrollIntoViewIfNeeded();
    const info = await loc.evaluate((el) => {
      const cs = getComputedStyle(el);
      // Computed colours come back as rgb()/rgba() or, for color-mix(), as color(srgb r g b / a).
      const nums = (cs.color.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
      const unit = cs.color.startsWith('color(') ? 255 : 1;
      const [r, g, b] = [nums[0]! * unit, nums[1]! * unit, nums[2]! * unit];
      const a = (nums[3] ?? 1) * 255;
      // Only the area the glyphs occupy counts (not the rounded corners of a pill or button around them).
      const range = document.createRange(); range.selectNodeContents(el);
      const box = range.getBoundingClientRect();
      const hide = (n: HTMLElement) => { n.style.setProperty('color', 'transparent', 'important'); n.style.setProperty('-webkit-text-fill-color', 'transparent', 'important'); n.style.setProperty('text-shadow', 'none', 'important'); };
      hide(el as HTMLElement); el.querySelectorAll<HTMLElement>('*').forEach(hide);
      return { rgba: [r, g, b, a], px: parseFloat(cs.fontSize), bold: Number(cs.fontWeight) >= 700, clip: { x: Math.max(0, box.x), y: Math.max(0, box.y), width: Math.max(2, box.width), height: Math.max(2, box.height) } };
    });
    const shot = await page.screenshot({ clip: info.clip, animations: 'disabled' });
    const stat = await tool.evaluate(async ({ b64, rgba }) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(bmp.width, bmp.height); const g = c.getContext('2d')!; g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
      const lin = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
      const lum = (r: number, g2: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g2) + 0.0722 * lin(b);
      const a = rgba[3]! / 255; const ratios: number[] = [];
      for (let i = 0; i < d.length; i += 16) { // every 4th pixel is plenty
        const br = d[i]!, bg = d[i + 1]!, bb = d[i + 2]!;
        const t = lum(rgba[0]! * a + br * (1 - a), rgba[1]! * a + bg * (1 - a), rgba[2]! * a + bb * (1 - a)), b = lum(br, bg, bb);
        ratios.push((Math.max(t, b) + 0.05) / (Math.min(t, b) + 0.05));
      }
      ratios.sort((x, y) => x - y);
      return { low: ratios[Math.floor(ratios.length * 0.05)]!, min: ratios[0]! };
    }, { b64: shot.toString('base64'), rgba: info.rgba });
    const large = info.px >= 24 || (info.bold && info.px >= 18.66);
    out.push({ screen, selector, px: info.px, bold: info.bold, large, low: Math.round(stat.low * 100) / 100, min: Math.round(stat.min * 100) / 100, need: large ? 3 : 4.5 });
  }
  return out;
}

for (const v of VIEWPORTS) {
  test(`seven screens at ${v.w}x${v.h}: festive theme, layout rules, gift hit areas, opening frames, sealed coupon`, async ({ browser }) => {
    test.setTimeout(150_000);
    const dir = path.join(OUT, v.mobile ? 'mobile' : 'desktop');
    fs.mkdirSync(dir, { recursive: true });
    const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: 2, hasTouch: v.mobile, isMobile: v.mobile, locale: 'th-TH', timezoneId: 'Asia/Bangkok', baseURL: PROD });
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    const c = identity(v.id);
    const shot = async (name: string) => { await page.waitForTimeout(250); await page.screenshot({ path: path.join(dir, `${name}-${v.w}x${v.h}.png`) }); };
    const inViewport = async (loc: ReturnType<Page['locator']>, what: string) => {
      const b = await loc.boundingBox();
      expect(b, what).not.toBeNull();
      expect(b!.y, `${what} top`).toBeGreaterThanOrEqual(0);
      expect(b!.y + b!.height, `${what} bottom inside the viewport`).toBeLessThanOrEqual(v.h + 1);
    };

    // 01 Landing: primary action reachable without scrolling; compact summary instead of a long list; no demo menu.
    await open(page, `/c/${SLUG}`);
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
    await expectNoHorizontalOverflow(page);
    await inViewport(page.getByRole('button', { name: 'ร่วมกิจกรรม', exact: true }), 'landing CTA');
    await expect(page.locator('.cs-info ul')).toHaveCount(0);
    await expect(page.getByTestId('reward-summary')).toBeVisible();
    await expect(page.getByTestId('simulation-watermark')).toHaveCount(0);
    await expect(page.getByText(/DEMO0|E2E0/)).toHaveCount(0); // no test credentials on production pages
    // Secret Santa A4 theme is live: cognac / forest / champagne-gold tokens, the landing scene art, nothing from the purple set.
    const themeUse = await page.evaluate(() => {
      const cs = getComputedStyle(document.querySelector('.cs-root')!);
      const urls = [...document.images].map((i) => i.currentSrc).concat([cs.getPropertyValue('--bg-mobile'), cs.getPropertyValue('--bg-desktop'), cs.getPropertyValue('--snow')]);
      return { primary: cs.getPropertyValue('--primary').trim().toLowerCase(), green: cs.getPropertyValue('--green').trim().toLowerCase(), gold: cs.getPropertyValue('--gold').trim().toLowerCase(), purple: urls.filter((u) => /purple|winter-background|-realistic\./.test(u)) };
    });
    expect(themeUse).toEqual({ primary: '#984a1b', green: '#203b27', gold: '#d5aa64', purple: [] });
    expect(await page.locator('.cs-stage').getAttribute('data-scene')).toBe('landing');
    expect(await page.locator('.cs-scenery').evaluate((el) => getComputedStyle(el).backgroundImage)).toMatch(/christmas-v4\/landing-scene/);
    await shot('01-landing');
    const measured: Contrast[] = [];
    const tool = v.w === 390 ? await ctx.newPage() : null;
    const check = async (screen: string, selectors: string[]) => { if (tool) measured.push(...await measureContrast(page, tool, screen, selectors)); };
    await check('landing', ['.cs-ribbon', '.cs-info-row b', '.cs-info-row span', '.cs-info .cs-btn', '.cs-link.dark', '.cs-disclosure']);
    if (tool) { await page.reload(); await page.locator('.cs-root[data-hydrated="true"]').waitFor(); }

    // 02 Terms: only the legal text scrolls; consent (unchecked) and continue stay inside the viewport.
    await page.getByRole('button', { name: 'ร่วมกิจกรรม', exact: true }).click();
    await page.getByTestId('terms-body').waitFor();
    await expect(page.getByRole('checkbox')).not.toBeChecked();
    await expect(page.getByRole('checkbox')).toBeEnabled();
    await expect(page.getByRole('button', { name: 'ดำเนินการต่อ' })).toBeDisabled();
    await inViewport(page.getByRole('checkbox'), 'terms consent');
    await inViewport(page.getByRole('button', { name: 'ดำเนินการต่อ' }), 'terms continue');
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), 'terms page itself does not scroll').toBeLessThanOrEqual(1);
    expect(await page.getByTestId('terms-body').evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
    await shot('02-terms');
    await check('terms', ['.cs-title', '.cs-terms-body h2', '.cs-terms-body p', '.cs-terms-body h3', '.cs-terms-version', '.cs-check span', '[data-screen="terms"] > .cs-link']);
    if (tool) { await page.reload(); await page.getByTestId('terms-body').waitFor(); }
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'ดำเนินการต่อ' }).click();

    // 03 Verify
    await page.getByLabel('Brand ID / Customer ID').waitFor();
    await expectNoHorizontalOverflow(page);
    await expect(page.getByLabel('Brand ID / Customer ID')).toHaveValue(''); // nothing pre-filled in production
    await shot('03-verify');
    await check('verify', ['.cs-title', '.cs-sub', '.cs-field label', '.cs-verify-form .cs-btn', '.cs-privacy', '[data-screen="verify"] > .cs-link']);
    if (tool) { await page.reload(); await page.getByLabel('Brand ID / Customer ID').waitFor(); await page.locator('.cs-root[data-hydrated="true"]').waitFor(); }
    await verify(page, c);

    // 04 Selection: every gift is its own control, at least 44px, and its centre is not covered by a neighbour.
    await page.waitForURL(/\/gifts$/);
    await gift(page, 6).waitFor();
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
    await expectNoHorizontalOverflow(page);
    const hit = await page.locator('.cs-gift').evaluateAll((els) => els.map((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { w: Math.round(r.width), h: Math.round(r.height), own: top === el || el.contains(top) };
    }));
    expect(hit).toHaveLength(6);
    for (const [i, g] of hit.entries()) {
      expect(g.w, `gift ${i + 1} width`).toBeGreaterThanOrEqual(44);
      expect(g.h, `gift ${i + 1} height`).toBeGreaterThanOrEqual(44);
      expect(g.own, `gift ${i + 1} centre is clickable`).toBe(true);
    }
    // Not a uniform grid: the cluster uses more than two distinct vertical positions.
    const tops = new Set(await page.locator('.cs-gift').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().bottom))));
    expect(tops.size).toBeGreaterThan(2);
    await shot('04-select');
    await check('select', ['.cs-title.gold', '.cs-remaining', '.cs-hint']);
    if (tool) { await page.reload(); await gift(page, 6).waitFor(); await page.locator('.cs-root[data-hydrated="true"]').waitFor(); await expect(gift(page, 6)).toBeEnabled(); }

    // 05 Opening: hold the timed hand-over (fake page clock) and sample the CSS animation at fixed times.
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    await gift(page, v.id % 6 + 1).click();
    await page.waitForURL(/\/opening$/);
    await page.locator('.cs-box .lid').waitFor();
    const frame = async (ms: number) => page.evaluate((t) => {
      for (const a of document.getAnimations()) { const d = a.effect?.getComputedTiming().duration; if (typeof d === 'number' && d > 1000) { a.pause(); a.currentTime = t; } }
      const q = (s: string) => getComputedStyle(document.querySelector(s)!);
      return { closed: Number(q('.cs-box .closed').opacity), lid: q('.cs-box .lid').transform, lidO: Number(q('.cs-box .lid').opacity), glow: Number(q('.cs-box .glow').opacity), coupon: Number(q('.cs-box .cs-mystery').opacity), couponT: q('.cs-box .cs-mystery').transform };
    }, ms);
    // No skip control exists, and tapping the scene does nothing (the clock is held, so any navigation would be a skip).
    await expect(page.locator('main[data-screen="opening"]').getByRole('button')).toHaveCount(0);
    await expect(page.getByText(/ข้าม/)).toHaveCount(0);
    const f250 = await frame(250); await shot('05a-opening-0250ms');
    const f1000 = await frame(1000); await shot('05b-opening-1000ms');
    const f1500 = await frame(1500); await shot('05c-opening-1500ms');
    const f2300 = await frame(2300); await shot('05d-opening-2300ms');
    const f3000 = await frame(3000); await shot('05e-opening-3000ms');
    const f3900 = await frame(3900); await shot('05f-opening-3900ms');
    expect(f250.closed, 'starts as the closed box').toBe(1);
    expect(f250.coupon, 'no coupon yet').toBe(0);
    expect(f1000.closed, 'closed cover is gone').toBe(0);
    expect(f1000.lid, 'lid is lifting').not.toBe('none');
    expect(f1500.lid).not.toBe(f1000.lid);
    expect(f1500.coupon, 'coupon still inside the box at 1.5 s').toBe(0);
    expect(f2300.coupon, 'coupon rising out of the box').toBe(1);
    expect(f2300.glow, 'light from the opening').toBeGreaterThan(0.5);
    expect(f3000.couponT).not.toBe(f2300.couponT);
    expect(f3900.couponT, 'coupon settles above the box').not.toBe(f3000.couponT);
    expect(f3900.lidO, 'lid has left the scene').toBe(0);
    for (let i = 0; i < 4; i++) await page.locator('.cs-box').click({ force: true });
    await page.keyboard.press('Enter'); await page.keyboard.press('Space'); await page.keyboard.press('Escape');
    expect(page.url(), 'taps and keys do not skip the opening').toMatch(/\/opening$/);
    await page.clock.runFor(4500);
    await page.clock.resume();

    // 06 Mystery coupon: sealed, tappable, and it stays sealed until the tap.
    await page.waitForURL(/\/coupon$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('คูปองปริศนา');
    await expect(page.getByTestId('reveal-button')).toBeEnabled();
    await expect(page.getByText('แตะคูปองเพื่อเปิดดูรางวัล')).toBeVisible();
    await expect(coupon(page)).toHaveAccessibleName(/แตะเพื่อเปิดดูรางวัล/);
    await inViewport(coupon(page), 'mystery coupon');
    const cb = (await coupon(page).boundingBox())!;
    expect(cb.width).toBeGreaterThanOrEqual(200); expect(cb.height).toBeGreaterThanOrEqual(120);
    await expectNoHorizontalOverflow(page);
    await expect(page.getByTestId('voucher')).toHaveCount(0);
    const sealedText = await page.locator('.cs-stage').innerText();
    expect(sealedText, 'no reward value on the sealed coupon screen').not.toMatch(/ลด|%|บาท|Reference|MOCK-/);
    expect((await results(page)).results, 'server has released no result yet').toHaveLength(0);
    await page.waitForTimeout(2500); // no timer reveals it
    expect(page.url()).toMatch(/\/coupon$/);
    await expect(page.locator('main[data-journey="COUPON_READY"]')).toBeVisible();
    await shot('06-coupon');
    await check('coupon', ['.cs-coupon .cs-title', '.cs-coupon .cs-sub', '.cs-tap']);
    if (tool) { await page.reload(); await coupon(page).waitFor(); } // refresh while waiting: same sealed coupon
    await coupon(page).focus();
    await page.keyboard.press('Enter'); // keyboard reveal

    // 07 Result
    await page.waitForURL(/\/result$/);
    await expect(page.getByTestId('voucher')).toBeVisible();
    await expect(page.getByTestId('result-brand-id')).toHaveText(c.brandId);
    await expect(page.getByTestId('result-reference')).toHaveText(/^MOCK-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    await expectNoHorizontalOverflow(page);
    if (v.h >= 844) await inViewport(page.getByRole('button', { name: 'กลับหน้าหลัก' }), 'result actions');
    await expect(page.getByTestId('history')).toHaveCount(0);
    await shot('07-result');
    await check('result', ['.cs-congrats .gold', '.cs-congrats', '.cs-voucher b', '.cs-voucher strong', '.cs-voucher span', '.cs-data h2', '.cs-data-row dt', '.cs-data-row dd', '.cs-data-date', '.cs-notice span', '.cs-notice p', '[data-testid="cs-link"]', '.cs-btn.secondary']);
    // No purple left anywhere in the customer flow's own stylesheet values.
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.cs-root')!).getPropertyValue('--primary').trim().toLowerCase())).toBe('#984a1b');
    if (tool) {
      fs.mkdirSync(path.resolve('docs', 'evidence'), { recursive: true });
      fs.writeFileSync(path.resolve('docs', 'evidence', 'v4-contrast-390x844.json'), JSON.stringify(measured, null, 1));
      const weak = measured.filter((m) => m.low < m.need);
      expect(weak, `text contrast below WCAG AA: ${JSON.stringify(weak)}`).toEqual([]);
    }
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}

// ── V4: mandatory opening, sealed mystery coupon, refresh / interruption recovery ───────────────────────────
/** Counts customer API calls of one kind made by the page (the browser's own requests, not the test's). */
function countCalls(page: Page, re: RegExp): { n: number } {
  const c = { n: 0 };
  page.on('request', (r) => { if (r.method() === 'POST' && re.test(new URL(r.url()).pathname)) c.n += 1; });
  return c;
}
async function toGifts(page: Page, id: number) {
  const c = identity(id);
  await acceptTerms(page);
  await verify(page, c);
  await page.waitForURL(/\/gifts$/);
  return c;
}

test('V4 opening cannot be skipped; the coupon never opens by itself; double tap reveals once', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  await toGifts(page, 121);
  const draws = countCalls(page, /\/draw$/);
  const reveals = countCalls(page, /\/reveal$/);
  await gift(page, 2).click();
  await gift(page, 2).click({ force: true, timeout: 2000 }).catch(() => {}); // second tap on the box: ignored
  await page.waitForURL(/\/opening$/);
  const t0 = Date.now();
  await expect(page.locator('main[data-screen="opening"]').getByRole('button')).toHaveCount(0); // no skip control at all
  // Hammer the screen for three seconds: taps, keys, forward navigation.
  while (Date.now() - t0 < 3000) {
    await page.mouse.click(190, 400);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.evaluate(() => history.forward());
    await page.waitForTimeout(120);
  }
  expect(page.url(), 'still opening after 3 s of taps').toMatch(/\/opening$/);
  await expect(page.getByTestId('voucher')).toHaveCount(0);
  await page.waitForURL(/\/coupon$/);
  expect(Date.now() - t0, 'the full sequence played').toBeGreaterThanOrEqual(3700);
  expect(draws.n, 'one draw request for the whole sequence').toBe(1);

  // Screen 06 waits. Five seconds later it is still sealed and the server has released nothing.
  await page.waitForTimeout(5000);
  expect(page.url()).toMatch(/\/coupon$/);
  await expect(page.getByTestId('voucher')).toHaveCount(0);
  expect(await page.locator('.cs-stage').innerText()).not.toMatch(/ลด|%|บาท|MOCK-/);
  const sealed = await results(page);
  expect(sealed.results).toHaveLength(0);
  expect(sealed.sealed).toHaveLength(1);
  expect(reveals.n, 'no reveal without a tap').toBe(0);
  expect((await me(page)).status).toBe('REVEAL_PENDING');

  await coupon(page).dblclick();
  await expect(page.locator('main[data-journey="COUPON_REVEALING"]')).toBeVisible();
  await page.waitForURL(/\/result$/);
  expect(reveals.n, 'double tap sends one reveal').toBe(1);
  expect(draws.n, 'revealing never draws').toBe(1);
  await expect(page.getByTestId('result-reference')).toHaveText(sealed.sealed[0]!.reference);
  const after = await results(page);
  expect(after.results).toHaveLength(1);
  expect(after.sealed).toHaveLength(0);
  expect(after.remaining).toBe(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('V4 refresh during opening, while the coupon waits, during the reveal and after it: always the same committed draw', async ({ page }) => {
  test.setTimeout(90_000);
  await toGifts(page, 122);
  const draws = countCalls(page, /\/draw$/);
  await gift(page, 4).click();
  await page.waitForURL(/\/opening$/);
  await page.waitForTimeout(1200);
  const ref = (await me(page)).pendingReference!;
  expect(ref).toMatch(/^MOCK-/);
  // B. refresh in the middle of the opening: the same sealed draw, its coupon still unopened
  await page.reload();
  await page.waitForURL(/\/(opening|coupon)$/);
  expect((await me(page))).toMatchObject({ status: 'REVEAL_PENDING', pendingReference: ref });
  await page.waitForURL(/\/coupon$/, { timeout: 20_000 });
  // C. refresh while the coupon waits
  await page.reload();
  await expect(coupon(page)).toBeVisible();
  await expect(page.getByTestId('voucher')).toHaveCount(0);
  expect((await me(page))).toMatchObject({ status: 'REVEAL_PENDING', pendingReference: ref });
  // D. the reveal reaches the server but the page is refreshed before the answer arrives
  let held = 0;
  await page.route('**/results/*/reveal', async (route) => { held += 1; await route.fetch().catch(() => null); /* never answered */ });
  await coupon(page).click();
  await expect.poll(async () => (await me(page)).status).toBe('RESULT_PENDING');
  await page.unroute('**/results/*/reveal');
  await page.reload();
  await page.waitForURL(/\/result$/);
  await expect(page.getByTestId('result-reference')).toHaveText(ref);
  expect(held).toBe(1);
  // E. refresh after the reveal
  await page.reload();
  await expect(page.getByTestId('result-reference')).toHaveText(ref);
  await page.goto(`/c/${SLUG}/coupon`);
  await page.waitForURL(/\/result$/); // an opened coupon cannot be "opened" again
  const r = await results(page);
  expect(r.results.map((x) => x.reference)).toEqual([ref]);
  expect(r.remaining).toBe(0);
  expect(draws.n).toBe(1);
});

test('V4 connection lost after the draw committed: recovery leads to the sealed coupon of the same draw', async ({ page }) => {
  test.setTimeout(60_000);
  await toGifts(page, 123);
  // A. the server commits, the answer is lost, and the page is refreshed while the request is still open
  await page.route('**/api/v1/campaigns/*/draw', async (route) => { await route.fetch().catch(() => null); await route.abort('connectionreset'); });
  await gift(page, 1).click();
  await expect(page.getByTestId('draw-error')).toBeVisible();
  await page.unroute('**/api/v1/campaigns/*/draw');
  const state = await me(page);
  expect(state.status).toBe('REVEAL_PENDING');
  await page.reload();
  await page.waitForURL(/\/coupon$/); // gift selection hands over to the sealed coupon; no second draw is possible
  await tapCoupon(page);
  await expect(page.getByTestId('result-reference')).toHaveText(state.pendingReference!);
  const r = await results(page);
  expect(r.results).toHaveLength(1);
  expect(r.remaining).toBe(0);
});

test('V4 connection lost during the reveal: the coupon stays sealed on screen and a second tap shows the same reward', async ({ page }) => {
  test.setTimeout(60_000);
  await toGifts(page, 125);
  await gift(page, 6).click();
  await page.waitForURL(/\/coupon$/, { timeout: 20_000 });
  const ref = (await me(page)).pendingReference!;
  let dropped = 0;
  await page.route('**/results/*/reveal', async (route) => { if (dropped++ === 0) await route.abort('connectionreset'); else await route.continue(); });
  await coupon(page).click();
  await expect(page.getByTestId('reveal-error')).toContainText('แตะคูปองอีกครั้ง');
  await expect(page.locator('main[data-journey="COUPON_READY"]')).toBeVisible();
  await expect(page.getByTestId('voucher')).toHaveCount(0);
  expect((await me(page)).status).toBe('REVEAL_PENDING');
  await coupon(page).click();
  await page.waitForURL(/\/result$/);
  await expect(page.getByTestId('result-reference')).toHaveText(ref);
  expect((await results(page)).results).toHaveLength(1);
});

test('V4 two chances: each draw has its own opening and its own coupon tap; stock and chances move once per draw', async ({ page }) => {
  test.setTimeout(90_000);
  const c = await toGifts(page, 124);
  expect(c.chances).toBe(2);
  await openGift(page, 1);
  const first = await reference(page);
  await page.getByRole('button', { name: /เปิดกล่องถัดไป \(เหลือ 1 สิทธิ์\)/ }).click();
  await page.waitForURL(/\/gifts$/);
  await gift(page, 3).click();
  await page.waitForURL(/\/opening$/);
  await page.waitForURL(/\/coupon$/, { timeout: 20_000 });
  // a second chance never bypasses the coupon, and the first result is not shown in its place
  await expect(page.getByTestId('voucher')).toHaveCount(0);
  expect((await results(page)).results.map((x) => x.reference)).toEqual([first]);
  await tapCoupon(page);
  expect(await reference(page)).not.toBe(first);
  const r = await results(page);
  expect(r.results).toHaveLength(2);
  expect(r.remaining).toBe(0);
});
