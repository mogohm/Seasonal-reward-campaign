import { expect, test, type Page } from '@playwright/test';
import { coupon, DEMO, DEMO_CODE, expectNoHorizontalOverflow, gift, shot, watchErrors } from './helpers';

// Isolated internal demo target (separate build + process on :3200, no database). T34, T33.
async function enter(page: Page): Promise<void> {
  await page.goto(DEMO);
  await page.getByLabel('Access code').fill(DEMO_CODE);
  await page.getByRole('button', { name: 'Enter demo' }).click();
  await expect(page.getByTestId('demo-forced')).toBeVisible();
}
async function playTo(page: Page, giftNo: number): Promise<void> {
  await page.getByRole('button', { name: 'ร่วมกิจกรรม', exact: true }).click();
  await page.getByTestId('terms-body').waitFor();
  await expect(page.getByTestId('simulation-watermark')).toBeVisible();
  const skip = page.getByRole('button', { name: 'ไปที่ท้ายเงื่อนไข' });
  // The jump control disappears by itself once the end of the terms is in view, so a missed click is fine.
  if (await skip.isVisible().catch(() => false)) await skip.click({ timeout: 2000 }).catch(() => {});
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'ดำเนินการต่อ' }).click();
  // Mock credentials are pre-filled from the studio; they are fake identifiers.
  await expect(page.getByLabel('Brand ID / Customer ID')).toHaveValue('DEMO0001');
  await expect(page.getByTestId('simulation-watermark')).toBeVisible();
  await page.getByRole('button', { name: 'ตรวจสอบสิทธิ์' }).click();
  await gift(page, giftNo).waitFor();
  await expect(page.getByTestId('simulation-watermark')).toBeVisible();
  await gift(page, giftNo).click();
  // The demo shows the same mandatory opening sequence and the same mystery coupon as production.
  await expect(page.locator('main[data-screen="opening"]')).toBeVisible();
  await expect(page.getByRole('button', { name: /ข้าม/ })).toHaveCount(0);
  await coupon(page).waitFor({ timeout: 15_000 });
  await expect(page.getByTestId('voucher')).toHaveCount(0);
  await page.waitForTimeout(1200);
  await expect(page.locator('main[data-screen="coupon"][data-journey="COUPON_READY"]')).toBeVisible(); // waits for the tap
  await coupon(page).click();
  await page.getByTestId('result-reference').waitFor({ timeout: 15_000 });
}

test('demo: access gate, forced outcome, persistent watermark, capture mode, reset (T34)', async ({ page }, info) => {
  const errors = watchErrors(page);
  const foreign: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== DEMO || u.pathname.startsWith('/api/v1')) foreign.push(r.url()); });

  // Gate
  await page.goto(DEMO);
  await expect(page.getByRole('heading', { name: 'Internal demo' })).toBeVisible();
  await expect(page.getByTestId('demo-forced')).toHaveCount(0);
  await page.getByLabel('Access code').fill('not-the-right-code');
  await page.getByRole('button', { name: 'Enter demo' }).click();
  await expect(page.locator('.demo-error')).toHaveText('Access denied.');
  await shot(page, info, 'demo', '00-gate');
  errors.length = 0; // the refused attempt logs an expected 401
  await enter(page);

  // Studio + watermark on the first screen
  await expect(page.getByTestId('simulation-watermark')).toBeVisible();
  await expect(page.getByTestId('demo-brand-id')).toHaveText('DEMO0001');
  await expectNoHorizontalOverflow(page);
  await shot(page, info, 'demo', '01-studio-landing');

  // Forced outcome: the 50% mock coupon
  await page.getByTestId('demo-forced').selectOption('mock-c');
  await playTo(page, 2);
  await expect(page.getByTestId('voucher')).toContainText('ลด 50%');
  await expect(page.getByTestId('result-reference')).toHaveText(/^DEMO-/);
  await expect(page.getByTestId('result-brand-id')).toHaveText('DEMO0001');
  await expect(page.getByTestId('simulation-watermark')).toBeVisible();
  await shot(page, info, 'demo', '02-result-forced-with-controls');

  // Capture mode hides the controls — the watermark and DEMO badge stay.
  await page.getByTestId('demo-capture').click();
  await expect(page.getByTestId('demo-forced')).toHaveCount(0);
  await expect(page.getByTestId('simulation-watermark')).toBeVisible();
  await expect(page.getByTestId('simulation-watermark')).toContainText('ภาพจำลอง');
  await expect(page.getByText('DEMO ONLY')).toBeVisible();
  await expect(page.locator('.cs-watermark-overlay')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shot(page, info, 'demo', '03-result-capture-mode');
  await page.getByRole('button', { name: 'Show demo controls' }).click();
  await expect(page.getByTestId('demo-forced')).toBeVisible();

  // Reset & replay with "no reward"
  await page.getByTestId('demo-forced').selectOption('NO_REWARD');
  await page.getByTestId('demo-reset').click();
  await expect(page.getByRole('button', { name: 'ร่วมกิจกรรม', exact: true })).toBeVisible();
  await playTo(page, 1);
  await expect(page.getByTestId('no-reward')).toBeVisible();
  await expect(page.getByTestId('voucher')).toHaveCount(0);
  await expect(page.getByTestId('simulation-watermark')).toBeVisible();
  await shot(page, info, 'demo', '04-result-no-reward');

  // Simulated campaign states
  await page.getByTestId('demo-state').selectOption('ENDED');
  await page.getByTestId('demo-reset').click();
  await expect(page.getByTestId('campaign-state')).toHaveText('กิจกรรมสิ้นสุดแล้ว');
  await expect(page.getByTestId('simulation-watermark')).toBeVisible();

  // Isolation: the whole demo ran without one request to another origin or to a production API path.
  expect(foreign).toEqual([]);
  expect(errors, errors.join('\n')).toEqual([]);

  // Sign out closes the studio again.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Internal demo' })).toBeVisible();
});
