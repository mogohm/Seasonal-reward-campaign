# N8TH Secret Santa — marketing brief (received 20 Dec 2026)

> Updated by the marketing review of 22 Dec 2026: see docs/21-marketing-review-22dec.md. Where the two differ (dates, 100,000 release day, headline, contact button, "all prizes gone", sheet), docs/21 is current.

Source: "Brief N8TH SECRET SANTA Landing page.pdf" (6 pages). This file says what the brief asks for, where each
item lives in the project, and what is still a proposal. Everything is a **MOCK configuration**: the campaign
carries `mock: true`, so it is invisible in production and cannot be activated there until the values are approved.

Try it locally: `SEED_N8_PREVIEW=1 npm run db:seed`, then open `/c/n8th-secret-santa`
(fake member: N8 Nickname `SantaFan01`, phone `0822000001`; more in `fixtures/customers-n8.mock.csv`).
Without `SEED_N8_PREVIEW` the campaign keeps the briefed dates and shows "coming soon" until 25 Dec.

## Where each page of the brief went

| Brief | Implemented as | Where to change it |
|---|---|---|
| p1 Landing: title, thank-you line, "กว่า 1,000,000฿", period, who may join, one gift per account, button | Campaign title + `copy.tagline`, `copy.headline`, `copy.periodText`, `copy.eligibilityNotes`, `copy.couponOverview`, `copy.ctaLabel` | `config/campaign.n8-secret-santa.mock.json` → seeded into campaign settings |
| p2 Prize table (internal) | Eight reward rows, all `visible: false`; weights out of 7,000; stock = briefed quantity; release day = `availableFrom`; "every day" = `dailyCap` | Admin → รางวัล (window and daily cap are editable) |
| p3 Period 25 Dec 00.00 – 31 Dec 23.59 (Thai time), "หมดเวลากิจกรรม" | `startAt` 2026-12-25T00:00+07:00, `endAtExclusive` 2027-01-01T00:00+07:00, `copy.endedText` | Admin → ตั้งค่า |
| p3 Phone + N8 Nickname on the same account, case-sensitive | `verifyBy: "NICKNAME"`; `customers.nickname`; exact match | campaign config |
| p3 Mismatch / not-found messages | One combined message, `copy.verifyErrorText` (see "Differences") | campaign config |
| p3 Already took part | `defaultChances: 1`; `copy.alreadyJoinedText` shown with the earlier result | campaign config |
| p3 Daily member upload at 21.00 | Existing import wizard, now with an optional "Nick name N8" column | Admin → ลูกค้า → นำเข้า |
| p4 10 no-prize lines, 4 win lines, P$ line, credit date | `copy.noRewardMessages`, `copy.winHeadlines`, `copy.rewardLine` (`{value}`), `copy.creditNote` | campaign config |
| p5 Six conditions, checkbox, button | Terms version `N8SS-MOCK-1` (lines "01 …" to "06 …"), `copy.termsAcceptLabel`, `copy.termsContinueLabel` | Admin → ตั้งค่า → เงื่อนไข |
| p6 Collection sheet | Admin → ผู้ได้รับรางวัล → "ส่งออกตามรูปแบบชีตการตลาด": the sheet's five columns in order | — |

## How the draw follows the prize table

- Weights: 1, 1, 3, 5, 10, 20, 100, 350 and 6,510 for "no prize" = 7,000. That gives exactly the briefed rates
  (0.0143 % … 5 %, 7 % in total). Stock is the briefed quantity, so no more than 490 prizes / 250,000 baht can
  ever be issued, whatever the number of players.
- New policy `TO_NO_REWARD`: when a prize cannot be drawn right now (before its release day, today's cap reached,
  or out of stock) its weight is added to "no prize". The other prizes keep their briefed rate; nothing is
  renormalised. Existing campaigns keep `RENORMALIZE` and behave as before.
- Release day and daily cap are checked inside the same locked transaction as stock and chance, on the database
  clock; "today" is the calendar day in Asia/Bangkok. Every draw stores which prizes were held back and why.
- The prize table never reaches the browser: rewards are hidden from the public campaign payload, and the browser
  test checks that weights, caps, release days and the totals are absent.

## Differences from the brief (deliberate; all listed in docs/05)

1. **One message for "mismatch" and "not found".** Two different messages would let anyone test which phone
   numbers or nicknames are members. Both briefed sentences are shown together.
2. **"Already took part" still shows the earlier result.** A member who closed the page before seeing the result
   must be able to get it back; no second draw is possible.
3. **Order of steps stays terms → verify → choose a gift.** The briefed button "ไปหน้าสุ่มของขวัญ" therefore
   leads to the verification form first.
4. **The collection sheet is not written to automatically.** The sheet is open to anyone with the link and no
   Google credentials were supplied; sending member phone numbers there needs an explicit decision. An export in
   the same five columns is provided instead.
5. **"กล่องของขวัญแดงเขียว"** in the brief versus the approved cream / cognac A4 art: the A4 art is kept.

## Not confirmed — proposed values in the mock configuration

- Daily caps for the "every day" tiers (2, 3, 15, 50 per day) and one per day for the 10,000 and 5,000 tiers.
- A prize whose release day passes without a winner stays available until the campaign ends.
- The privacy notice (the brief has none), the wording under "opening the gift", the CS link (unused here).
- The headline "กว่า 1,000,000฿" is copied from the brief as-is; the prize budget in the same brief is 250,000 baht.

## What chance cannot guarantee

Rates are per draw. Whether the 100,000-baht prize is actually given depends on how many members play from
30 Dec onward: with N plays the chance that it goes out is 1 − (1 − 1/7000)^N (about 13 % for 1,000 plays,
51 % for 5,000). The same holds for every release day. If marketing needs a prize to be given on its day for
certain, that is a different rule (for example "the Nth eligible play of the day") and must be decided and approved.

Also by design: when no prize at all can be drawn (everything out of stock or held back) the draw stops and the
member keeps the chance. With the briefed numbers that happens only when all 490 prizes are gone.

## Verification run (20 Dec 2026)

See the final hand-over message and `docs/evidence/n8-*.log` for the observed results.
