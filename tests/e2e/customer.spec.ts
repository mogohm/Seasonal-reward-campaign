import { expect, test } from '@playwright/test';
import { acceptTerms, customer, open, expectNoHorizontalOverflow, coupon, gift, openGift, tapCoupon, shot, SLUG, verify, watchErrors } from './helpers';

// Runs on every project: 1440x900 + 390x844 + 360x740 (Chromium), 768x1024 + 390x844 (WebKit) — T36, T37.
test.describe('customer flow', () => {
  test('seven screens end to end: terms → verify → pick → open → coupon → result (T04, T35, T36, T37)', async ({ page }, info) => {
    const errors = watchErrors(page);
    const c = customer(info, 1);
    const seenUrls: string[] = [];
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) seenUrls.push(f.url()); });
    const apiUrls: string[] = [];
    page.on('request', (r) => apiUrls.push(r.url()));

    await open(page, `/c/${SLUG}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await shot(page, info, 'customer', '01-landing');

    await page.getByRole('button', { name: 'ร่วมกิจกรรม', exact: true }).click();
    await page.getByTestId('terms-body').waitFor();
    await shot(page, info, 'customer', '02-terms');
    // Terms gate: continue is impossible before acceptance.
    await expect(page.getByRole('button', { name: 'ดำเนินการต่อ' })).toBeDisabled();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'ดำเนินการต่อ' }).click();

    await page.getByLabel('Brand ID / Customer ID').fill(c.brandId);
    await page.getByLabel(/เบอร์โทรศัพท์มือถือ/).fill(c.mobile);
    await expectNoHorizontalOverflow(page);
    await shot(page, info, 'customer', '03-verify');
    await page.getByRole('button', { name: 'ตรวจสอบสิทธิ์' }).click();

    await page.waitForURL(/\/gifts$/);
    await expect(page.getByTestId('remaining')).toContainText(String(c.chances));
    await gift(page, 2).waitFor();
    await expectNoHorizontalOverflow(page);
    await shot(page, info, 'customer', '04-gifts');
    await gift(page, 2).click();

    await page.waitForURL(/\/opening$/);
    await page.waitForTimeout(600);
    await shot(page, info, 'customer', '05-opening', false);
    await page.waitForURL(/\/coupon$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/คูปองรางวัล\s*พร้อมแล้ว!/);
    await expect(page.getByText('แตะคูปองเพื่อเปิดดูรางวัล')).toBeVisible();
    await expect(page.getByTestId('voucher')).toHaveCount(0); // nothing about the reward before the tap
    await shot(page, info, 'customer', '06-coupon', false);
    await tapCoupon(page);

    // Result: voucher + the customer's own full identifiers + reference, from the server record.
    await expect(page.getByTestId('voucher')).toBeVisible();
    await expect(page.getByTestId('result-brand-id')).toHaveText(c.brandId);
    await expect(page.getByTestId('result-mobile')).toHaveText(c.mobile);
    await expect(page.getByTestId('result-reference')).toHaveText(/^MOCK-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    await expect(page.getByTestId('simulation-watermark')).toHaveCount(0); // demo watermark never appears in production target
    await expectNoHorizontalOverflow(page);
    await shot(page, info, 'customer', '06-result');

    // T35: no PII or reference in any page URL or request URL.
    const reference = (await page.getByTestId('result-reference').textContent()) ?? '';
    for (const u of [...seenUrls, ...apiUrls]) {
      expect(u).not.toContain(c.brandId);
      expect(u).not.toContain(c.mobile);
    }
    for (const u of seenUrls) expect(u).not.toContain(reference);

    // Refresh keeps the same committed result (and does not draw again).
    await page.reload();
    await expect(page.getByTestId('result-reference')).toHaveText(reference);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('wrong ID/phone pair gets one generic message and no session (T03, T05)', async ({ page }, info) => {
    const real = customer(info, 1);
    await acceptTerms(page);
    await verify(page, { brandId: real.brandId, mobile: '0899999999' }); // real ID, wrong phone
    const a = (await page.getByTestId('verify-error').textContent()) ?? '';
    await verify(page, { brandId: 'NOT-A-CUSTOMER', mobile: '0899999999' }); // unknown ID
    await expect(page.getByTestId('verify-error')).toBeVisible();
    const b = (await page.getByTestId('verify-error').textContent()) ?? '';
    expect(a).toBe(b); // identical message: no enumeration of which field was wrong
    expect(a.length).toBeGreaterThan(0);
    await shot(page, info, 'customer', 'state-verify-error');
    // Client-side format hint (no request) for a malformed number.
    await verify(page, { brandId: 'X', mobile: '12' });
    await expect(page.locator('#cs-mobile-hint')).toBeVisible();
    // Still no session: the draw page sends the visitor back.
    await page.goto(`/c/${SLUG}/gifts`);
    await page.waitForURL(new RegExp(`/c/${SLUG}$`));
  });

  test('direct navigation cannot skip terms or verification (T01, T41)', async ({ page }) => {
    for (const step of ['gifts', 'opening', 'coupon', 'result']) {
      await page.goto(`/c/${SLUG}/${step}`);
      await page.waitForURL(new RegExp(`/c/${SLUG}$`));
    }
    // Verify without having accepted terms: server refuses and the UI returns to terms.
    await open(page, `/c/${SLUG}/verify`);
    await verify(page, { brandId: 'E2E0001', mobile: '0811000001' });
    await page.waitForURL(/\/terms$/);
  });

  test('two chances: second draw only by an explicit tap after the first result, then no chances left (T16)', async ({ page }, info) => {
    const c = customer(info, 4);
    expect(c.chances).toBe(2);
    await acceptTerms(page);
    await verify(page, c);
    await page.waitForURL(/\/gifts$/);
    await expect(page.getByTestId('remaining')).toContainText('2');
    await openGift(page, 1);
    const first = (await page.getByTestId('result-reference').textContent()) ?? '';

    // The shown result counts as seen (V3): the gift page is reachable again, but visiting it draws nothing —
    // the second chance is only used by an explicit tap on a box.
    await expect(page.locator('main[data-screen="result"][data-seen="true"]')).toBeVisible();
    await page.goto(`/c/${SLUG}/gifts`);
    await expect(page.getByTestId('remaining')).toContainText('1');
    await page.goto(`/c/${SLUG}/result`);
    await expect(page.getByTestId('result-reference')).toHaveText(first);

    await page.getByRole('button', { name: /เปิดกล่องถัดไป/ }).click();
    await page.waitForURL(/\/gifts$/);
    await expect(page.getByTestId('remaining')).toContainText('1');
    await openGift(page, 3);
    await expect(page.getByTestId('result-reference')).not.toHaveText(first);
    await expect(page.getByRole('button', { name: /เปิดกล่องถัดไป/ })).toHaveCount(0);
    await expect(page.locator('main[data-screen="result"][data-seen="true"]')).toBeVisible();
    await shot(page, info, 'customer', 'state-result-second');
    await page.getByRole('button', { name: /ดูประวัติรางวัลทั้งหมด/ }).click();
    await expect(page.getByTestId('history').getByRole('button')).toHaveCount(2);
    await shot(page, info, 'customer', 'state-result-history');

    // Come back later in a clean browser context: history is shown, no new draw is possible.
    await page.context().clearCookies();
    await acceptTerms(page);
    await verify(page, c);
    await page.waitForURL(/\/result$/);
    // History lists both draws; opening the first entry shows the original reference again.
    await page.getByRole('button', { name: /ดูประวัติรางวัลทั้งหมด/ }).click();
    await page.getByRole('button', { name: /ครั้งที่ 1:/ }).click();
    await expect(page.getByTestId('result-reference')).toHaveText(first);
    // No chance left: the gift page always leads back to the committed result, never to a new draw.
    await page.goto(`/c/${SLUG}/gifts`);
    await page.waitForURL(/\/result$/);
    await expect(page.getByRole('button', { name: /เปิดกล่องถัดไป/ })).toHaveCount(0);
    const me = (await (await page.request.get(`/api/v1/campaigns/${SLUG}/me`)).json()) as { data: { remaining: number; intentId: string | null } };
    expect(me.data.remaining).toBe(0);
    expect(me.data.intentId).toBeNull();
  });

  test('double tap and lost response: exactly one result, recoverable (T11, T13, T39)', async ({ page }, info) => {
    const c = customer(info, 2);
    await acceptTerms(page);
    await verify(page, c);
    await page.waitForURL(/\/gifts$/);

    // The server commits the draw, then the response is lost on the way back.
    let dropped = 0;
    await page.route('**/api/v1/campaigns/*/draw', async (route) => {
      if (dropped === 0) { dropped += 1; await route.fetch().catch(() => null); await route.abort('connectionreset'); }
      else await route.continue();
    });
    await gift(page, 2).dblclick(); // double tap on the same box
    await expect(page.getByTestId('draw-error')).toBeVisible();
    await shot(page, info, 'customer', 'state-network-error');
    await page.getByRole('button', { name: 'ตรวจสอบผลอีกครั้ง' }).click();
    await tapCoupon(page); // the committed draw is recovered as its sealed coupon, never drawn again
    await expect(page.getByTestId('result-reference')).toBeVisible();

    // Exactly one committed result and no chance left for this 1-chance customer.
    const r = await page.request.get(`/api/v1/campaigns/${SLUG}/results`);
    const body = (await r.json()) as { data: { results: unknown[]; remaining: number } };
    expect(body.data.results).toHaveLength(1);
    expect(body.data.remaining).toBe(0);
  });

  test('campaign states: coming soon, ended, maintenance, unknown (state screens)', async ({ page }, info) => {
    for (const [slug, text] of [['soon-mock', 'กิจกรรมกำลังจะเริ่ม'], ['ended-mock', 'กิจกรรมสิ้นสุดแล้ว'], ['maint-mock', 'ระบบกำลังปรับปรุง']] as const) {
      await page.goto(`/c/${slug}`);
      await expect(page.getByTestId('campaign-state')).toHaveText(text);
      await expect(page.getByRole('button', { name: 'ร่วมกิจกรรม', exact: true })).toBeDisabled();
      await expectNoHorizontalOverflow(page);
      await shot(page, info, 'customer', `state-${slug.replace('-mock', '')}`);
    }
    const res = await page.goto('/c/does-not-exist');
    expect(res?.status()).toBe(404);
    await expect(page.getByText('ไม่พบหน้าที่ต้องการ')).toBeVisible();
  });
});

test.describe('accessibility & theme (desktop Chromium only)', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop-chromium', 'single-project scenario'); });

  test('keyboard-only flow with reduced motion (T38)', async ({ browser }, info) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 900 }, locale: 'th-TH', baseURL: 'http://localhost:3100' });
    const page = await ctx.newPage();
    const c = customer(info, 3);
    await open(page, `/c/${SLUG}`);
    const start = page.getByRole('button', { name: 'ร่วมกิจกรรม', exact: true });
    await start.focus();
    await expect(start).toBeFocused();
    // Visible focus indicator.
    const outline = await start.evaluate((el) => { const s = getComputedStyle(el); return `${s.outlineStyle}|${s.outlineWidth}|${s.boxShadow}`; });
    expect(outline === 'none|0px|none').toBe(false);
    await page.keyboard.press('Enter');
    await page.getByTestId('terms-body').waitFor();
    // The terms text is a focusable, keyboard-scrollable region; consent is a plain checkbox (Space).
    await page.getByTestId('terms-body').focus();
    await page.keyboard.press('End');
    await page.getByRole('checkbox').focus();
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'ดำเนินการต่อ' }).focus();
    await page.keyboard.press('Enter');
    await page.getByLabel('Brand ID / Customer ID').focus();
    await page.keyboard.type(c.brandId);
    await page.keyboard.press('Tab');
    await expect(page.getByLabel(/เบอร์โทรศัพท์มือถือ/)).toBeFocused();
    await page.keyboard.type(c.mobile);
    await page.keyboard.press('Enter'); // submit the form from the keyboard
    await page.waitForURL(/\/gifts$/);
    await expect(gift(page, 1)).toBeEnabled();
    await gift(page, 1).focus();
    await page.keyboard.press('Tab');
    await expect(gift(page, 2)).toBeFocused(); // gifts are reachable in order
    const t0 = Date.now();
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/coupon$/);
    expect(Date.now() - t0, 'reduced motion replaces the long opening sequence with a short static transition').toBeLessThan(3000);
    // Reduced motion never removes the mystery coupon interaction: it still waits for an explicit action.
    await page.waitForTimeout(1200);
    expect(page.url()).toMatch(/\/coupon$/);
    await expect(page.getByTestId('voucher')).toHaveCount(0);
    await coupon(page).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/result$/);
    await expect(page.getByTestId('result-reference')).toBeVisible();
    await ctx.close();
  });

  test('a second season is only a theme + config change (T43)', async ({ page }, info) => {
    const errors = watchErrors(page);
    await open(page, '/c/newyear-sample');
    await expect(page.locator('.cs-root')).toHaveAttribute('data-theme', 'sample-newyear');
    const primaryNewYear = await page.locator('.cs-root').evaluate((el) => getComputedStyle(el).getPropertyValue('--primary').trim());
    await shot(page, info, 'customer', 'theme-newyear-landing');
    await acceptTerms(page, 'newyear-sample');
    await verify(page, { brandId: 'NY0001', mobile: '0812000001' });
    await page.waitForURL(/\/gifts$/);
    await expect(page.getByRole('group', { name: /กล่องของขวัญ/ }).getByRole('button')).toHaveCount(5); // this theme shows 5 boxes
    await openGift(page, 5);
    await expect(page.getByTestId('result-reference')).toBeVisible();
    await shot(page, info, 'customer', 'theme-newyear-result');

    await page.goto(`/c/${SLUG}`);
    await expect(page.locator('.cs-root')).toHaveAttribute('data-theme', /christmas/);
    const primaryChristmas = await page.locator('.cs-root').evaluate((el) => getComputedStyle(el).getPropertyValue('--primary').trim());
    expect(primaryChristmas).not.toBe(primaryNewYear);
    expect(errors, errors.join('\n')).toEqual([]);
  });
});
