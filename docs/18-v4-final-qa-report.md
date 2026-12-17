# 18 — V4 final QA report

Date of the run: 17 Dec 2026, local machine (Windows 11, Node 24, Playwright Chromium and WebKit, disposable
PostgreSQL). Nothing was deployed. Every number below comes from a command that was run after the last code
change; logs are in `docs/evidence/v4-*.log`.

## Result

| Check | Command | Outcome |
|---|---|---|
| Lint | `npx eslint .` | exit 0 |
| Types | `npm run typecheck` | exit 0 |
| Unit + integration (real PostgreSQL) | `node scripts/vitest.mjs run` | 101 passed, 0 failed (8 files) |
| Production build | `npx next build` | exit 0 |
| Demo build | `npm run demo:build` | exit 0 |
| Production/demo isolation of the artifacts | `node scripts/verify-artifact.mjs` | PASSED |
| Browser E2E (production build + demo build + throwaway DB) | `npx playwright test` | 67 passed, 0 failed, 123 skipped |
| Text contrast on rendered pixels, 390x844 | part of the E2E run | 37 elements, 0 below WCAG AA; lowest 3.55 (large gold heading, needs 3.0) |
| Customer videos | `node scripts/record-flow-videos.mjs` | 3 recorded; frames reviewed |

The 123 skips are by design: API, admin, security and V4 scenario tests run once on desktop Chromium instead of
on all five browser projects.

Earlier runs on the same day, before the final one: the first V4 scenario run had 5 viewport tests failing on a
test-only file-name pattern; one run failed the contrast check for the privacy line on the verify screen (2.17,
fixed with a dark pill); one full run had 1 failure caused by a closed request context in the new security test
(test bug, fixed). The final run above has no failures.

## What the tests cover

| Requirement | Test | Level |
|---|---|---|
| Seven screens in order, fresh customer | `workflow-v4` "fresh customer: exactly seven stages" | Browser, real API + DB |
| Seven screens on 5 browser projects | `customer.spec` "seven screens end to end" | Browser |
| Returning customer, history view | `workflow-v4` "returning customer" | Browser |
| Exhausted customer | `workflow-v4` "exhausted customer" | Browser |
| Terms acceptance, invalid verification | `customer.spec` (T01, T03, T05), `terms-verify.test` | Browser, integration |
| Successful draw, failed draw (pool unavailable) | `workflow-v4` "reward pool unavailable", `draw.test` T08–T10 | Browser, integration |
| Double tap on a box | `customer.spec` (T11), `workflow-v4` "opening cannot be skipped" (1 draw request) | Browser |
| Opening is mandatory; taps, keys, forward navigation do not skip it | `workflow-v4` "opening cannot be skipped" (≥ 3.7 s measured), viewport tests (held clock) | Browser |
| Coupon hides the reward until the tap | viewport tests, `reveal.test` V4-01, `security.spec` draw API | Browser, integration, API |
| Coupon never opens by itself | `workflow-v4` (5 s wait, 0 reveal requests), viewport tests (2.5 s), demo | Browser |
| Coupon double tap = one reveal | `workflow-v4` "double tap reveals once", `reveal.test` V4-02 (8 parallel reveals) | Browser, integration |
| Refresh during opening, on the coupon, during reveal, after reveal | `workflow-v4` "refresh during opening…" | Browser |
| Connection lost after the draw committed | `workflow-v4` "connection lost after the draw committed", `customer.spec` (T13) | Browser |
| Connection lost during the reveal | `workflow-v4` "connection lost during the reveal" | Browser |
| Same reference after recovery | all recovery tests above | Browser |
| No second chance or stock deduction | `reveal.test` V4-02, V4-03 (snapshot of draws/chances/stock), `draw.test` T11–T16 | Integration |
| Concurrent draw requests | `draw.test` T11 (12 parallel), T12; `workflow-v4` "two tabs" | Integration, browser |
| Reveal is owner-only | `reveal.test` V4-04, `security.spec` (401 anonymous, 404 other customer) | Integration, API |
| State machine guards | `journey.test` (6 tests) | Unit |
| Reduced motion still needs the tap | `customer.spec` keyboard-only + reduced motion (T38) | Browser |
| Production/demo isolation | `security.spec` (T33, T44), `verify-artifact` | Browser, build |
| Demo shows opening, coupon tap, result | `demo.spec`, `demo.test` | Browser, unit |
| Admin regression | `admin.spec` (4 tests), `admin.test`, `import.test` | Browser, integration |
| Layout at 375x812, 390x844, 430x932, 768x1024, 1440x900 | `workflow-v4` "seven screens at …" (no horizontal overflow, controls inside the viewport, 44 px gift targets, opening frames) | Browser |
| Theme is red/green/gold, no purple image requested | same viewport tests | Browser |

## Visual review

Screens reviewed by eye from the captured files: all seven at 390x844, the opening frames at 390x844, four screens
each at 768x1024 and 1440x900, and frames of the mobile video. Boards for 375x812 and 430x932 were generated and
passed the automated layout checks but were not inspected by eye.

- Screenshots: `artifacts/v4/screenshots/mobile/` (36 files), `artifacts/v4/screenshots/desktop/` (24 files).
- Boards: `artifacts/v4/visual-comparison/` (reference vs V4, purple V3 vs V4, opening frames, one board per
  viewport, video frame sheets).
- Videos: `docs/video/customer-flow-mobile-390x844.webm` (30.1 s), `customer-flow-desktop-1440x900.webm` (29.6 s),
  `customer-flow-returning-mobile-390x844.webm`. Each shows the whole opening and the coupon waiting before the tap.
  The V3 videos are kept in `docs/video/before-v4/`.

Fixed during the review: white text on the bright snow of the opening and coupon screens (added a ruby veil);
bow covering the reward name (moved up); mirrored text visible mid-flip (faces now swap at the half turn);
floating animation moved off the tap target so the button itself does not move.

## Differences from the stakeholder reference

| Reference | Current | Why |
|---|---|---|
| Village with lit houses behind the scene | Red sky, snow and pines only | Not in the source art; needs generated art (request #1, #2) |
| Thick 3D coupon | Flat gold vector coupon with gradients and a photographic bow | Same (request #13–15) |
| Opening: box lid flies up inside a spiral of light | Lid lifts and tilts, rays, sparkles and particles in CSS | CSS effects only |
| Hamburger menu icons in the header | No menu | The site has no menu destinations |
| "คูปองรวมมูลค่ากว่า 300,000 บาท" | Reward summary from configuration | Value is not an approved business rule (doc 05) |
| Result button "เก็บคูปองไว้ใช้งาน" | "ติดต่อแอดมินรับคูปอง" + screenshot notice | Existing claim process kept, as required |
| Hand cursor on gifts/coupon | None in screenshots | It is an illustration of a tap, not UI |

## Not verified

- Real phones (iOS Safari, Android Chrome) and real screen readers. WebKit ran only as Playwright's engine.
- Contrast at sizes other than 390x844, and on the opening screen (moving image).
- Stock = 1 contention and stale terms through the browser (covered by integration tests only).
- A real 15 s network timeout; the tests cut the connection instead.
- Load test T40.
- The migration on any database other than local and disposable test databases.

## Known limits and open decisions

- Final art: see `IMAGE_GENERATION_REQUESTS_V4.md`.
- Decisions for the owner are listed in `docs/05-pending-decisions.md` (sealed reward, 4 s opening, final art,
  green usage).
- Deploying V4 needs migration `0003_coupon_reveal.sql` before the new code serves traffic; old clients calling
  the new draw API would not find `result` in the answer. Deploy both together in a maintenance window.

## Approval gate

Work stops here. Nothing is deployed and nothing is committed (the folder is not a git repository).
Waiting for visual approval of the V4 theme and the seven-step flow.
