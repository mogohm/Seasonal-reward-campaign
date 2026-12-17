# Test report

Run date: 2026-12-11, local machine (Windows 11, Node 24.18, PostgreSQL 18.7 from `embedded-postgres`,
Playwright 1.66 Chromium + WebKit). All data synthetic. Raw output of every command is in `docs/evidence/`.

## 1. Commands executed and observed results

| # | Command | Result | Evidence |
|---|---|---|---|
| 1 | `npx eslint .` | exit 0, no findings | `01-lint.log` |
| 2 | `npm run typecheck` | exit 0 | `02-typecheck.log` |
| 3 | `node scripts/vitest.mjs run` (unit + integration, real PostgreSQL) | **90 passed / 90** in 6 files (35 unit, 55 integration) | `03-vitest-unit-integration.log` |
| 4 | `npx next build` (production target) | exit 0, 49 routes | `04-build-production.log` |
| 5 | `APP_TARGET=demo next build` (demo target) | exit 0, 3 demo API routes + `/` | `05-build-demo.log` |
| 6 | `node scripts/verify-artifact.mjs` | PASSED (996 files scanned) | `06-verify-artifact.log` |
| 7 | `npx playwright test` (built targets, 5 projects) | **51 passed, 0 failed, 59 skipped** | `07-playwright-e2e.log`, `.json` |
| 8 | `node scripts/load-test.mjs 600 50,100,200` | integrity OK, 0 server errors (informational) | `08-load-test.log`, `load-test-result.json` |

The 59 skips are intentional: scenarios that change shared data or test HTTP only are executed once (desktop
Chromium) and skipped on the other four projects; admin scenarios run on desktop and tablet only.

Playwright projects: 1440×900 Chromium, 390×844 Chromium (touch), 360×740 Chromium (touch), 768×1024 WebKit,
390×844 WebKit (iPhone profile). Screenshots: `docs/screenshots/{customer,admin,demo}/` (109 files; the six customer
screens exist for all four required sizes).

## 2. Acceptance inventory (`tests/acceptance.csv`)

Status meanings: **Pass** = automated test executed and passed in the runs above. **Partial** = executed, with the
stated gap. **Not run** = not executed.

| ID | Scenario | Status | Where it is tested |
|---|---|---|---|
| T01 | Verify before terms acceptance | Pass | integration `terms-verify` T01; e2e "direct navigation cannot skip terms" |
| T02 | Old terms after version change | Pass | integration T02, T02b |
| T03 | ID with a different phone → generic rejection | Pass | integration T03, T03b; e2e "wrong ID/phone pair" (identical message) |
| T04 | Leading zeros and +66 phone | Pass | integration T04; unit phone tests; e2e main flow |
| T05 | Invalid phone / rate limit | Pass | integration T05 (throttling); e2e client hint + generic error |
| T06 | Before start / after end | Pass | integration T06 (both); e2e state screens |
| T07 | Missing approved config → activation rejected | Pass | integration T07, T07b; unit readiness (34 missing-item cases); e2e draft campaign |
| T08 | Locked / inactive / zero stock excluded | Pass | integration T08 (200 draws); unit pool |
| T09 | All rewards unavailable → no chance consumed | Pass | integration T09, T09b; load run (445 + 600 + 600 refusals, chances intact) |
| T10 | Race for last stock | Pass | integration T10 (30-way race), T10b (60 concurrent over 25 units) |
| T11 | Double tap same intent | Pass | integration T11 (12 parallel); e2e double click; e2e API 5 parallel sends |
| T12 | Two tabs, different keys, same intent | Pass | integration T12 |
| T13 | Retry after lost response | Pass | integration T13, T13b; e2e lost-response recovery |
| T14 | Exception before commit → full rollback | Pass | integration T14 |
| T15 | Stale intent replay | Pass | integration T15, T15b |
| T16 | Multiple chances, explicit next action | Pass | integration T16, T16b; e2e two-chance customer on 5 projects |
| T17 | Admin changes config concurrently | Pass | integration T17 |
| T18 | Approved no-reward mode | Pass | integration T18 (mode is implemented; whether it is used is decision D02) |
| T19 | Session expired / wrong owner reference | Pass | integration T19; e2e API (401 without session, 404 for another customer's reference) |
| T20 | Recovery after campaign end | Partial | integration T20 passes. The retention policy that should bound it is not approved (D10). |
| T21 | Multiple CSV and XLSX files | Pass | integration T21; unit import parsing; e2e import wizard |
| T22 | Numeric Excel ID lost leading zero | Pass | integration T22 |
| T23 | Same file re-import | Pass | integration T23 |
| T24 | Same ID, different phone | Pass | integration T24, T24b |
| T25 | Existing used chances preserved | Pass | integration T25 |
| T26 | Malicious formulas / oversized file | Pass | integration T26 |
| T27 | Unauthorised role changes stock → 403 | Pass | integration T27; e2e admin API RBAC (HTTP 403, no mutation); unit matrix |
| T28 | Stale expected version | Pass | integration T28 |
| T29 | Concurrent CS claim | Pass | integration T29; e2e claim through the UI |
| T30 | Cancel with reason, no stock return | Pass | integration T30 |
| T31 | Screenshot / forged reference | Pass | integration T31; e2e CS looks up the database record by reference |
| T32 | Export formula injection and role restriction | Pass | integration T32; e2e export 403/200 + audit entry; unit CSV |
| T33 | Forced reward request in production | Pass | e2e: strict schema rejects client outcome (422, nothing deducted); demo endpoints 404 on production; artifact check |
| T34 | Demo reset / replay / capture, watermark | Pass | e2e demo on 5 projects (no request leaves the demo origin); unit demo gateway |
| T35 | No full phone/ID in URLs, logs, cache | Partial | e2e checks every page and request URL, `no-store` headers, masked lists and audit entries, POST-only forms. No analytics is integrated. Log redaction is implemented, but production log output was not inspected by an automated test. |
| T36 | 390×844 and 360×740, six screens | Pass | e2e on both sizes: no horizontal overflow, result data present; screenshots |
| T37 | iOS Safari / Android Chrome / tablet / desktop | Partial | Passed on Playwright WebKit (phone, tablet) and Chromium (phone emulation, desktop). **Not run on real iOS or Android devices.** |
| T38 | Keyboard and reduced motion | Partial | e2e keyboard-only flow with reduced motion passes on desktop Chromium. No screen-reader or automated contrast audit was run. |
| T39 | Network failure during draw | Pass | e2e on 5 projects: response dropped after commit → recovery shows the same single result |
| T40 | Approved concurrent peak | **Not run** | No approved peak or thresholds exist (D09), so this cannot be evaluated. An exploratory local run is reported in §3. |
| T41 | CSRF / XSS / SQL injection / auth bypass | Pass | e2e security suite (header + origin checks, injection payloads, stored XSS rendered as text, IDOR, unauthenticated access, URL/asset validation) |
| T42 | Dashboard aggregates reconcile, no PII | Pass | integration T42 |
| T43 | Switch seasonal manifest | Pass | e2e full flow on the sample New Year theme; unit registry |
| T44 | Production build has no demo routes / fake secrets | Pass | `verify:artifact`; e2e isolation test against both running targets |
| T45 | CS URL or terms unset → activation fails | Pass | integration T45; unit readiness; e2e draft campaign (HTTP 422 `ACTIVATION_BLOCKED`) |

Summary: 40 Pass, 4 Partial (T20, T35, T37, T38), 1 Not run (T40).

## 3. Exploratory load run (not a sign-off)

Setup: built production target, application + PostgreSQL + load generator on one developer machine, application pool
of 20 connections, 1,800 synthetic customers imported through the admin API (import + commit of 1,800 rows measured in
`load-test-result.json`). Each virtual user runs terms → accept → verify → me → draw → results. Total stock was 155
coupons on purpose, so the run also covers exhaustion under load.

| Concurrency | Flows | Time | Flows/s | Coupons | Refused (no stock, chance kept) | Server errors | Draw p50 / p95 / p99 |
|---|---|---|---|---|---|---|---|
| 50 | 600 | 6.3 s | 95 | 155 | 445 | 0 | 124 / 253 / 393 ms |
| 100 | 600 | 5.7 s | 106 | 0 | 600 | 0 | 204 / 310 / 334 ms |
| 200 | 600 | 5.7 s | 106 | 0 | 600 | 0 | 425 / 558 / 805 ms |

Database checks after the run: coupons issued = draw rows = stock decrease = 155; remaining stock 0; no negative
stock; no eligibility with used > total; no duplicate (customer, chance); used chances equal draw rows.

Limits of this measurement: stock ran out during the first level, so the draw latency at 100 and 200 concurrency is
the refusal path, not allocation. Numbers from a single shared machine do not predict production capacity. A real
T40 run needs the approved peak, a production-like environment and enough stock for the whole run.

## 4. Defects found by testing and fixed

| Found by | Defect | Fix |
|---|---|---|
| Integration | Local database created with the Windows code page; Thai text failed | UTF8 forced at init; migration asserts encoding |
| Integration | `uuid = text` type error in import commit | separate typed parameters |
| Integration | NUL-byte sentinel in admin search SQL | nullable-parameter predicates |
| e2e (WebKit) | Text typed before hydration was lost; a pre-hydration tap could natively submit the form and put identifiers in the URL | uncontrolled inputs, `method="post"`, submit disabled until hydrated (verify, admin login, demo login); regression test added |
| e2e | Demo studio controls were covered by the campaign's fixed backdrop and could not be clicked | stage uses `contain: paint`, panel raised |
| e2e | Test stack left an orphaned PostgreSQL process and blocked its fixed port | free port per run, graceful in-process teardown |
| Build | Demo and production targets shared generated route types and failed type checking | per-target tsconfig |

## 5. Not covered

- Real devices and real browsers on iOS/Android; assistive technology; automated colour-contrast audit.
- Production-like performance (T40) and any infrastructure concern (TLS, proxy headers, backups, monitoring).
- Penetration testing by an independent party; dependency advisories in `exceljs` are open (implementation notes §7).
- Real data: no real customer file, reward table, terms text or CS channel has been used or validated.

## V4 run — 17 Dec 2026 (festive theme, seven-step journey)

Latest results; they replace the counts above for the current code. Details: `docs/18-v4-final-qa-report.md`.

| Suite | Outcome |
|---|---|
| `npx eslint .` | exit 0 |
| `npm run typecheck` | exit 0 |
| `node scripts/vitest.mjs run` | 101 passed, 0 failed (8 files; adds `reveal.test.ts` 5 tests and `journey.test.ts` 6 tests) |
| `npx next build`, `npm run demo:build` | exit 0, exit 0 |
| `node scripts/verify-artifact.mjs` | PASSED |
| `npx playwright test` | 67 passed, 0 failed, 123 skipped by design |

Changed tests: `workflow-v3.spec.ts` became `workflow-v4.spec.ts` (16 tests: the 6 V3 scenarios updated for the
sealed coupon, 5 new V4 scenarios, 5 viewport tests); `customer.spec.ts`, `demo.spec.ts`, `admin.spec.ts`,
`security.spec.ts` and the integration tests were updated for the sealed draw answer and the coupon tap.
Not run: T40 load test, real devices.
