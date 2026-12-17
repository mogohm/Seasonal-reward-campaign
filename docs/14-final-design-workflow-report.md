# 14 — V3 design + workflow correction: final report

Date: 14 Dec 2026. Scope: the corrections requested in `v3-correction/` (audit `v3-correction/docs/12-video-design-workflow-audit.md`, mock prototype, V3 screen board, original six-screen reference) applied in place to the existing Next.js project. Nothing was rebuilt. Backend services, database schema, API contracts, admin modules and security controls are unchanged; the only change outside the customer screens is a two-line CSS fix in the admin layout (see "Defects found while testing").

**Status: implemented and tested locally. Waiting for visual approval. Not deployed.**

## 1. Why DEMO002 went straight to the result (W01)

It was the code doing what it was written to do, and the rule was stricter than any approved requirement.

- The server reports `RESULT_PENDING` while a draw's intent has no `acknowledged_at`. The old client only acknowledged a result when the customer pressed "เปิดกล่องถัดไป". A customer who saw the result and simply left stayed "pending" forever, so the next verification was routed to the old result even with a chance left.
- Local database, read-only check on 14 Dec: DEMO002 (2 chances) drew chance 1 on 12 Dec 02:53 UTC; its intent was acknowledged only on 14 Dec 07:05:01 UTC, three seconds before chance 2 was drawn (the moment the video pressed "next"). Between those two times every verification of DEMO002 led to the result screen.
- W02 check on the same data: 5 draws in the database, 5 distinct intents, 5 distinct idempotency keys, 5 distinct references; DEMO002 has chance 1 and chance 2 with different references. No double draw.
- No customer history was cleared or edited to investigate or to test.

`docs/02-architecture-api.md` says the acknowledgement is sent "after rendering result". The old behaviour (acknowledge on "next" only) was my own stricter reading, recorded as pending decision 3 in `docs/05-pending-decisions.md`. It was never an approved policy, so the audit's proposed precedence was implemented.

### Route precedence now (server state decides; nothing is decided or drawn in the browser)

| Server state after verification | Customer lands on |
|---|---|
| Committed draw whose result never reached the screen (`RESULT_PENDING`) | that same result (recovery) |
| Chances remaining (`CAN_DRAW`) | gift selection, with "ดูประวัติรางวัลเดิม" when earlier draws exist |
| No chances, earlier draws exist | latest result; history one tap away |
| No chances, no draws | "no chances" message on the verify screen |

How: the result screen tells the server the result was seen as soon as it is displayed (same idempotent `POST …/results/:reference/acknowledge` endpoint, no API change). A second draw still needs an explicit tap on a box; nothing auto-draws. The gift page now also redirects an exhausted customer to their result instead of showing an empty selection.

**Owner decision still needed (recorded in `docs/05-pending-decisions.md`):** confirm "seen = displayed" as the rule, or ask for the old "must press next" rule back. This is the one behaviour change in this round.

## 2. Audit items

| ID | Finding in the audit | What changed | Checked by |
|---|---|---|---|
| D01 | Hero looked detached; long reward list pushed the CTA down | Layered hero (two framing trees, warm backlight, four overlapping gifts, snow contact); reward list replaced by a one-line summary built from the campaign's live reward data; CTA and terms link inside the card. No "300,000 บาท" figure: it is not an approved value | Screenshots; test asserts CTA inside the viewport and no bullet list at 5 sizes |
| D02 | Whole page scrolled; consent hidden | Only the legal text scrolls inside the card; checkbox (never pre-checked) and "ดำเนินการต่อ" stay on screen. Terms text and version come from the server unchanged | Test asserts both controls inside the viewport and no page scroll at 5 sizes |
| D03 | Small controls, empty lower half | Larger title, icon + label panels, lock icon on the privacy line, winter foreground (tree, two gifts, snow). No credentials shown or pre-filled in production | Test asserts empty field and no `DEMO0…`/`E2E0…` text on production pages |
| W01 | Result shown before selection | See section 1 | 4 scenario tests (fresh, returning, exhausted, recovery) |
| D04 | Two rigid rows of equal gifts | One scene: large tree, halo, irregular cluster of six independent buttons (positions also defined for 5 and 7 boxes); gold glow on hover, focus and selection | Test asserts each gift ≥ 44 px, its centre is not covered by a neighbour, and more than two vertical positions |
| D05 | Reveal not proven by one frame | Closed box → body and lid as separate layers, lid lifts and tilts, light and rays come from the opening, four sparkles. Duration 1.7 s (was 1.4 s; audit asks 1–2 s). Reduced motion skips it | Frames captured at 100 / 500 / 1000 / 1500 ms at 5 sizes with assertions on cover opacity, lid transform and glow; existing reduced-motion test |
| D06 | Small data, generic voucher, history pushed the result down | Laurel beside the heading, tilted ticket, compact identity panel with copy icons (44 px targets), capture notice; history moved to its own view | Test asserts no history block on the result, history order newest first |
| W02 | Two rewards in history: expected? | Expected: DEMO002 has two chances. See section 1 for the uniqueness check | Returning-customer test asserts 2 distinct references, chance numbers [2, 1] |

Also changed, not in the audit:

- Terms: the "scroll to the end before the checkbox unlocks" gate is removed. `docs/01-requirements.md` lists it as a proposal only, and it conflicted with "always-reachable consent". Recorded in `docs/05-pending-decisions.md`.
- `laurel.svg` (supplied in the V3 package) added to `public/themes/christmas/` and to the theme manifest as an optional asset.
- 40 more synthetic customers in the e2e-only seed (E2E0081–E2E0120) for the new tests.

## 3. Before / after

- Before (V2, 390×844): `docs/screenshots/v3/before/`, sheet `docs/screenshots/v3/compare/before-six-screens-390x844.png`, videos `docs/video/before-v2/`.
- After: `docs/screenshots/v3/after/` (45 files: six screens plus four opening frames at 375×812, 390×844, 430×932, 768×1024, 1440×900), sheets `docs/screenshots/v3/compare/after-six-screens-*.png` and `after-opening-frames-390x844.png`.
- References used: `docs/screenshots/v3/compare/reference-original-six-screens.png`, `reference-v3-board.jpg`.
- Videos (recorded against a throwaway test stack with synthetic customers): `docs/video/customer-flow-mobile-390x844.webm` (23 s), `customer-flow-desktop-1440x900.webm` (23 s), `customer-flow-returning-mobile-390x844.webm` (60 s: draw, leave, come back to gift selection, history, second draw, history with two entries). Frames of all three were extracted and reviewed.

### Remaining differences from the original reference

| Screen | Difference | Reason |
|---|---|---|
| All | No status bar, no hamburger menu | Project rule: no device chrome; the brief defines no menu |
| Landing | Reward row shows a summary of configured rewards, not "คูปองรวมมูลค่ากว่า 300,000 บาท" | The total is not an approved value |
| Landing | Lamp post, string lights and the denser forest are missing | Not in the supplied assets; see art request below |
| Terms | Version line and "sample text" label added (mock campaign only) | Mock data must be labelled |
| Selection | No hand cursor; boxes are purple / ivory / gold instead of mostly purple | The hand is a mock-up annotation; colours follow the supplied gift set |
| Opening | Box colour follows the chosen box; reference shows purple with a white bow | Supplied art has gold-ribbon boxes only |
| Result | Reference ID, chance number and date added; copy buttons are icons | CS needs the reference to verify a claim |
| Result | "ลด 10%" etc. comes from the reward record | No reward text is baked into any image |

**Art request (optional, for closer fidelity):** the supplied tree and gift WebPs are reused; lighting and depth are done with CSS layers. To match the reference's richer scene, a text-free portrait hero/environment (forest, lamp, lights, snow ground) and one matched purple box set (closed, body, lid) with a white bow would be needed. No generic SVG gifts were drawn as a substitute.

## 4. Tests actually run (final run, 14 Dec 2026, after the last code change)

| Command | Result | Log |
|---|---|---|
| `npx eslint .` | exit 0 | `docs/evidence/v3-lint.log` |
| `npm run typecheck` | exit 0 | `docs/evidence/v3-typecheck.log` |
| `node scripts/vitest.mjs run` (unit + integration on real PostgreSQL) | 90 passed / 90, 6 files | `docs/evidence/v3-vitest.log` |
| `npx next build` | exit 0 | `docs/evidence/v3-build-prod.log` |
| `npm run demo:build` | exit 0 | `docs/evidence/v3-build-demo.log` |
| `node scripts/verify-artifact.mjs` | passed (no demo code in production artifact and the reverse) | `docs/evidence/v3-artifact.log` |
| `npx playwright test` (5 browser projects) | 62 passed, 0 failed, 103 skipped | `docs/evidence/v3-e2e.log` |

The 103 skips are by design: API-level, admin, security and V3 scenario tests run once on desktop Chromium instead of five times. Before V3 the suite had 51 passing tests; the 11 new ones are in `tests/e2e/workflow-v3.spec.ts`. The videos were re-recorded after this run; no code changed in between.

### Scenario coverage requested in the brief

| Scenario | Where | Level |
|---|---|---|
| Fresh customer, exactly six stages | `workflow-v3.spec.ts` "fresh customer" (E2E0091) | Browser, real API + DB |
| Returning customer with a chance left | "returning customer" (E2E0084) | Browser |
| Exhausted customer | "exhausted customer" (E2E0087) | Browser |
| Wrong pair | `customer.spec.ts` T03/T05 | Browser, 5 projects |
| Duplicate tap | `customer.spec.ts` T11 (double tap); `draw.test.ts` T11 (12 parallel requests) | Browser + integration |
| Same-key retry | "committed draw … recovered" (E2E0088): same key → same reference, `replayed: true` | API through the browser session |
| Two tabs | "two tabs" (E2E0089): both tabs end on one reference, one draw; `draw.test.ts` T12 | Browser + integration |
| Stock = 1, concurrent | `draw.test.ts` T10 (30 customers, last unit), T10b | Integration only |
| Reward unavailable | `draw.test.ts` T09/T09b (server rule); "reward pool unavailable" (UI state, mocked 503 response, then real `/me` confirms the chance is kept) | Integration + browser |
| Recovery after commit and reload | "committed draw … recovered"; `customer.spec.ts` T13 (lost response) and refresh on result | Browser |
| Expired session | "reward pool unavailable …" second half (cookies cleared mid-flow) | Browser |
| Stale terms | `terms-verify.test.ts` T02/T02b | Integration only |
| Inactive campaign | `customer.spec.ts` campaign states; `terms-verify.test.ts` T06 | Browser + integration |
| Reduced motion | `customer.spec.ts` T38 | Browser, desktop Chromium |
| CS action and reference copy | "exhausted customer": clipboard equals the server reference; mock campaign renders no CS link; reference readable only with the owner's session | Browser |
| Back / refresh | T16 and recovery tests (reload, direct URL to gifts/opening/result) | Browser |

### Text contrast

Measured on rendered pixels at 390×844 for 35 text elements across the five static screens (background captured with the text hidden, compared with the computed text colour under the glyph area; 5th-percentile ratio). All 35 meet WCAG AA (4.5:1 normal, 3:1 large); the lowest is 5.12 (white text on the primary button on the result screen). Data: `docs/evidence/v3-contrast-390x844.json`. The gold gradient headline on the landing page is not included (gradient-filled text cannot be measured this way).

### Defects found while testing, and fixed

1. Tablet and desktop: every customer page was 56 px taller than the viewport (root padding not included in its height). Present since V2; fixed.
2. Terms on desktop still overflowed by 2 px after that (stage border); fixed.
3. Contrast: "กลับหน้าหลัก" under the terms card was white on snow (1.76:1), and primary-button text was 3.93:1 on the result screen. Links on the photo background now sit on a dark pill; button, ribbon and remaining-chances gradients were darkened.
4. Admin audit table on a 768 px tablet (WebKit) overflowed sideways by 2 px when the top rows were long draw records. Layout-only fix in `src/components/admin/admin.css`.
5. A test of mine used a 2-chance identity for the "fresh" scenario; corrected (test error, not a product defect).

## 5. Not verified

- Real phones and tablets (only Chromium and WebKit emulation).
- The opening animation's smoothness on low-end devices.
- Stock = 1 concurrency, stale terms and the pool-unavailable server rule through a browser; they are covered at integration level against real PostgreSQL.
- Network timeout as a real 15 s wait; the lost-response path is tested by dropping the response.
- T40 load test at an approved peak (no approved figure yet).
- Contrast at sizes other than 390×844 and on the opening screen.

## 6. Changed files

Customer UI: `src/components/campaign/campaign.css`, `flow.tsx`, `screens-entry.tsx`, `screens-draw.tsx`; `src/themes/registry.ts`; `config/theme.christmas.json` (laurel asset, `animationMs` 1400 → 1700); `public/themes/christmas/laurel.svg` (new).
Admin: `src/components/admin/admin.css` (overflow fix only).
Tests and tools: `tests/e2e/workflow-v3.spec.ts` (new), `tests/e2e/customer.spec.ts`, `tests/e2e/helpers.ts`, `scripts/seed.ts` (e2e seed only), `scripts/shots-flow.mjs`, `scripts/record-customer-video.mjs`, `scripts/record-v3-videos.mjs` (new).
Docs: this file, `docs/05-pending-decisions.md`, `docs/10-progress-checklist.md`, `README.md`.
Not changed: `src/server/**`, `src/app/api/**`, migrations, admin screens' logic, `src/demo/mock-gateway.ts`. Nothing from the V3 prototype's mock reward generation or `sessionStorage` state was copied; the production client still only stores the per-intent idempotency key it stored before.

## 7. Approval gate

Stopped here for visual approval. To review locally: customer site `http://localhost:3000/c/christmas-mock`, internal demo `http://localhost:3200` (set "Chances" to 2 in the demo controls to replay the returning-customer case; the demo resets freely). No production deployment was made or prepared.
