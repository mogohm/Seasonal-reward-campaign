import fs from 'node:fs';
import path from 'node:path';
import { expect, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';

export const DEMO = 'http://localhost:3200';
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'e2e-only-Password-0001';
export const DEMO_CODE = process.env.E2E_DEMO_CODE ?? 'e2e-only-demo-code-0001';
export const SLUG = 'christmas-mock';
export const HEADERS = { 'x-requested-with': 'fetch' };

const PROJECTS = ['desktop-chromium', 'mobile-chromium', 'small-mobile-chromium', 'tablet-webkit', 'mobile-webkit'];
/**
 * Synthetic identity owned by (project, n). The seed creates E2E0001..E2E0140 with mobile 08110xxxxx;
 * every 4th customer has 2 chances. Each project owns 12 identities; n = 13..16 map to a shared API-only block.
 */
export function customer(info: TestInfo, n: number): { brandId: string; mobile: string; chances: number } {
  const p = PROJECTS.indexOf(info.project.name);
  if (p < 0 || n < 1 || n > 12) throw new Error('no identity for this project/index');
  return identity(p * 12 + n);
}
export function identity(i: number) {
  return { brandId: `E2E${String(i).padStart(4, '0')}`, mobile: `08110${String(i).padStart(5, '0')}`, chances: i % 4 === 0 ? 2 : 1 };
}

export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  return errors;
}

/** Evidence screenshots: docs/screenshots/<area>/<name>-<width>x<height>-<engine>.png */
export async function shot(page: Page, info: TestInfo, area: string, name: string, fullPage = true): Promise<void> {
  const vp = page.viewportSize();
  const dir = path.resolve('docs', 'screenshots', area);
  fs.mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(dir, `${name}-${vp?.width}x${vp?.height}-${page.context().browser()?.browserType().name() ?? 'browser'}.png`), fullPage });
}

export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over, 'page must not scroll horizontally').toBeLessThanOrEqual(1);
}

/** Open a campaign page and wait until React has hydrated it (controls are inert before that). */
export async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.locator('.cs-root[data-hydrated="true"]').waitFor();
}

export async function acceptTerms(page: Page, slug = SLUG): Promise<void> {
  await open(page, `/c/${slug}`);
  await page.getByRole('button', { name: 'ร่วมกิจกรรม', exact: true }).click();
  await page.getByTestId('terms-body').waitFor();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'ดำเนินการต่อ' }).click();
  await page.getByLabel('Brand ID / Customer ID').waitFor();
}

export async function verify(page: Page, c: { brandId: string; mobile: string }): Promise<void> {
  await page.getByLabel('Brand ID / Customer ID').fill(c.brandId);
  await page.getByLabel(/เบอร์โทรศัพท์มือถือ/).fill(c.mobile);
  await page.getByRole('button', { name: 'ตรวจสอบสิทธิ์' }).click();
}

export const coupon = (page: Page) => page.getByTestId('mystery-coupon');
/** Screen 06: wait for the sealed coupon (the opening sequence cannot be shortened) and tap it once. */
export async function tapCoupon(page: Page): Promise<void> {
  await page.waitForURL(/\/coupon$/, { timeout: 20_000 });
  await coupon(page).click();
  await page.waitForURL(/\/result$/);
}
/** Screens 04 → 07: pick a box, sit through the opening, tap the coupon, land on the result. */
export async function openGift(page: Page, n: number): Promise<void> {
  await gift(page, n).click();
  await tapCoupon(page);
}
export const gift = (page: Page, n: number) => page.getByRole('button', { name: `เลือกกล่องของขวัญ ${n}`, exact: true });

export async function adminLogin(request: APIRequestContext, account: string): Promise<void> {
  const r = await request.post('/api/v1/admin/auth/login', { headers: HEADERS, data: { subject: account, password: ADMIN_PASSWORD } });
  expect(r.status(), `login ${account}`).toBe(200);
}

export async function campaignId(request: APIRequestContext, slug = SLUG): Promise<string> {
  const r = await request.get('/api/v1/admin/auth/me');
  expect(r.status()).toBe(200);
  const me = ((await r.json()) as { data: { campaigns: { id: string; slug: string }[] } }).data;
  const c = me.campaigns.find((x) => x.slug === slug);
  if (!c) throw new Error(`no access to ${slug}`);
  return c.id;
}
