// N8TH Secret Santa — the marketing brief as a mock campaign (config/campaign.n8-secret-santa.mock.json).
// Members N8E2E0001.. are fabricated by the seed; each project owns 10 of them.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { expectNoHorizontalOverflow, open, shot, watchErrors } from './helpers';

const SLUG = 'n8th-secret-santa';
const brief = JSON.parse(fs.readFileSync(path.resolve('config/campaign.n8-secret-santa.mock.json'), 'utf8'));
const PROJECTS = ['desktop-chromium', 'mobile-chromium', 'small-mobile-chromium', 'tablet-webkit', 'mobile-webkit'];
function member(info: TestInfo, n: number) {
  const i = PROJECTS.indexOf(info.project.name) * 10 + n;
  return { nickname: `e2eNick${String(i).padStart(3, '0')}`, mobile: `08330${String(i).padStart(5, '0')}`, brandId: `N8E2E${String(i).padStart(4, '0')}` };
}
async function toVerify(page: Page) {
  await open(page, `/c/${SLUG}`);
  await page.getByRole('button', { name: brief.copy.ctaLabel, exact: true }).click();
  await page.getByTestId('terms-body').waitFor();
  const go = page.getByRole('button', { name: brief.copy.termsContinueLabel });
  await expect(page.getByRole('checkbox')).not.toBeChecked(); // never pre-ticked
  await expect(go).toBeDisabled();
  await page.getByRole('checkbox').check();
  await expect(go).toBeEnabled();
  await go.click();
  await page.getByLabel(/เบอร์โทรศัพท์มือถือ/).waitFor();
  await page.getByLabel(brief.copy.identifierLabel).waitFor(); // nickname is asked and kept; the phone alone decides
}
async function verify(page: Page, mobile: string, nickname = 'typedNick') {
  await page.getByLabel(brief.copy.identifierLabel).fill(nickname);
  await page.getByLabel(/เบอร์โทรศัพท์มือถือ/).fill(mobile);
  await page.getByRole('button', { name: 'ตรวจสอบสิทธิ์' }).click();
}

test('landing and terms carry the brief wording; the prize table is never sent to the browser', async ({ page, request }, info) => {
  const errors = watchErrors(page);
  await open(page, `/c/${SLUG}`);
  const landing = page.locator('[data-screen="landing"]');
  await expect(landing.getByRole('heading', { level: 1 })).toHaveText(brief.copy.landingTitle);
  await expect(landing).toContainText(brief.copy.tagline);
  await expect(page.getByTestId('landing-headline')).toHaveText(brief.copy.headline);
  await expect(landing).toContainText(brief.copy.periodText);
  // a note may carry its own line break: each part is its own line
  for (const n of brief.copy.eligibilityNotes as string[]) for (const part of n.split('\n')) await expect(page.getByTestId('eligibility-notes')).toContainText(part);
  // 22 Dec review: brand logo centred on the first screen, no coupon section, a sound button in the corner
  await expect(page.locator('.cs-header[data-logo="center"] img')).toHaveAttribute('src', brief.brandLogo);
  await expect(landing.locator('.cs-eyebrow')).toHaveCount(0);
  await expect(landing).not.toContainText('คูปอง');
  const logo = await page.locator('.cs-header img').boundingBox();
  const stage = await page.locator('.cs-stage').boundingBox();
  expect(Math.abs((logo!.x + logo!.width / 2) - (stage!.x + stage!.width / 2))).toBeLessThan(3);
  const mute = page.getByTestId('sound-toggle');
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('srw:sound'))).toBe('off');
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('reward-summary')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await shot(page, info, 'n8', '01-landing', false);

  const api = await (await request.get(`/api/v1/campaigns/${SLUG}`)).text();
  expect(JSON.parse(api).data.rewardsOverview).toEqual([]);
  for (const secret of ['"weight"', 'noRewardWeight', 'dailyCap', 'availableFrom', 'sheetSync', '100,000', '20,000', '6510']) expect(api, `public payload must not contain ${secret}`).not.toContain(secret);
  const html = await page.content();
  for (const secret of ['100,000', '20,000', '6510']) expect(html).not.toContain(secret);

  await page.getByRole('button', { name: brief.copy.ctaLabel, exact: true }).click();
  const body = page.getByTestId('terms-body');
  for (const line of brief.terms as string[]) await expect(body).toContainText(line.replace(/^\d{2}\s+/, ''));
  await expect(page.locator('.cs-term')).toHaveCount(6);
  await expect(page.locator('.cs-check')).toContainText(brief.copy.termsAcceptLabel);
  await shot(page, info, 'n8', '02-terms', false);
  expect(errors).toEqual([]);
});

test('phone only: an unknown number gets the briefed message with a way to get help; a member\'s number opens exactly one gift', async ({ page }, info) => {
  const m = member(info, 1);
  await toVerify(page);
  const [l1, l2] = (brief.copy.verifyErrorText as string).split('\n');
  await verify(page, '0899999999');
  await expect(page.getByTestId('verify-error')).toContainText(l1!);
  await expect(page.getByTestId('verify-error')).toContainText(l2!);
  // the "not found" answer comes with a contact-admin link and a way back to the conditions
  await expect(page.getByTestId('verify-contact')).toHaveAttribute('href', brief.csUrl);
  await expect(page.getByTestId('verify-contact')).toHaveText(brief.copy.contactHelpLabel);
  await expect(page.getByTestId('verify-terms')).toBeVisible();
  await shot(page, info, 'n8', '03-verify-error', false);

  // a missing nickname is asked for; any nickname is accepted with the member's phone and is the one shown and stored
  await verify(page, m.mobile, '');
  await expect(page.locator('#cs-brand-hint')).toBeVisible();
  await verify(page, m.mobile, `Typed${m.mobile.slice(-3)}`);
  await page.locator('[data-screen="gifts"]').waitFor();
  await expect(page.getByTestId('remaining')).toHaveText(brief.copy.chancesText);
  await expect(page.locator('.cs-header[data-logo="center"] img')).toHaveAttribute('src', brief.brandLogo); // feedback #3: the wide logo, centred, on every screen
  await shot(page, info, 'n8', '04-gifts', false);
  await page.locator('.cs-gifts button').first().click();
  await page.locator('[data-screen="opening"]').waitFor();
  await expect(page.locator('[data-screen="opening"]')).toContainText(brief.copy.openingSub);
  await page.getByTestId('mystery-coupon').waitFor({ timeout: 15_000 });
  await page.getByTestId('reveal-button').click();
  const result = page.locator('[data-screen="result"]');
  await result.waitFor();
  const won = (await page.getByTestId('voucher').count()) > 0;
  if (won) {
    expect(brief.copy.winHeadlines).toContain((await page.getByTestId('win-headline').innerText()).trim());
    // feedback #3: title, "P$ <value> บาท" on one line and the credit note are inside the coupon; no separate line under it
    await expect(page.getByTestId('coupon-title')).toHaveText(brief.copy.couponTitle);
    await expect(page.getByTestId('coupon-line')).toHaveText(/^P\$ [\d,]+ บาท$/);
    await expect(page.getByTestId('voucher').getByTestId('credit-note')).toHaveText(brief.copy.creditNote);
    await expect(page.getByTestId('reward-line')).toHaveCount(0);
  } else {
    expect(brief.copy.noRewardMessages).toContain((await page.getByTestId('no-reward').innerText()).trim());
    await expect(page.getByTestId('no-reward-sub')).toHaveText(brief.copy.noRewardSub);
  }
  // a winner gets the "tell the admin" link to the official LINE; a no-prize result has no such button
  if (won) { await expect(page.getByTestId('cs-link')).toHaveAttribute('href', brief.csUrl); await expect(page.getByTestId('cs-link')).toHaveText(brief.copy.contactLabel); }
  else await expect(page.getByTestId('cs-link')).toHaveCount(0);
  await expect(page.getByTestId('result-brand-id')).toHaveCount(0); // members do not know the internal ID
  await expect(result).not.toContainText(m.brandId);
  // feedback #2: a winner sees the member box (without "draw no. 1"); a no-prize result is the message alone
  if (won) { await expect(page.getByTestId('result-nickname')).toHaveText(`Typed${m.mobile.slice(-3)}`); await expect(result.locator('.cs-data-date')).not.toContainText('ครั้งที่'); }
  else await expect(result.locator('.cs-data')).toHaveCount(0);
  await expect(result.getByRole('button', { name: /เปิดกล่องถัดไป/ })).toHaveCount(0);
  const shown = (await page.getByTestId(won ? 'win-headline' : 'no-reward').innerText()).trim();
  const reference = won ? (await page.getByTestId('result-reference').innerText()).trim() : null;
  await shot(page, info, 'n8', won ? '07-result-win' : '07-result-no-prize', false);

  // Coming back: told they already took part, and shown the very same result and wording — no second draw.
  await page.context().clearCookies();
  await toVerify(page);
  await verify(page, m.mobile);
  await expect(page.getByTestId('already-joined')).toHaveText(brief.copy.alreadyJoinedText);
  if (reference) await expect(page.getByTestId('result-reference')).toHaveText(reference); else await expect(page.getByTestId('result-reference')).toHaveCount(0);
  expect((await page.getByTestId(won ? 'win-headline' : 'no-reward').innerText()).trim()).toBe(shown);
  await expect(page.locator('[data-screen="gifts"]')).toHaveCount(0);
  await shot(page, info, 'n8', '08-already-joined', false);
});
