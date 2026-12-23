# Agent instructions — Seasonal Reward Campaign
## Mission
Implement a reusable mobile-first seasonal rewards website, first theme Christmas 2026. Follow the source brief and this handover. The PPTX is the source for confirmed requirements; documents here propose implementation choices. If conflict, do not silently invent a business rule: record it in docs/05-pending-decisions.md.

## Proposed stack (not mandated by brief)
Next.js App Router + TypeScript strict + React + CSS modules or Tailwind; PostgreSQL (Neon-compatible), parameterized SQL via node-postgres or a compatible ORM using explicit transactions; Zod validation; mature auth provider/library for admin; Vitest + Playwright; ExcelJS or maintained equivalent for XLSX. Choose stable mutually compatible versions, pin lockfile. Respect existing repo conventions; document deviations. Node runtime for DB and import. Use server-only modules, not client secrets. No need for paid AI API at runtime.

## Hard constraints
- Production draw is server-only using cryptographic RNG. Every reward allocation is atomic with chance/stock update and audit snapshot. Never send weights, private data or reward-selection controls to public client.
- Brand ID string; phone normalized; matching pair in same customer record. No nickname. Terms acceptance before verify. Current version required on draw.
- Idempotency + per-chance intent + DB uniqueness. Refresh/multi-tab/retry must not duplicate draw. No client-selected reward. All boxes share pool. No eligible pool = no deduction.
- Demo is separately deployed or isolated mock store with internal authentication; forced outcomes absent from production artifact/routes. Only fake customers. Watermark simulated outputs; controls hidden while capture, watermark remains.
- Full mobile only on verified customer result and authorized CS detail; no PII in URLs, analytics or logs. Audit role/actor/time/reason with redaction. Screenshot is not proof of claim.
- No hardcoded actual rules, dates, claim URL or rewards. Production activation must be fail-closed pending approved settings and readiness.
- Source references are visual only; no screenshot-as-UI. Use supplied SVG/WebP and semantic HTML. No device chrome. Do not use online asset generation at runtime. Respect reduced motion.
- Never deploy publicly, use real data or destructive DB commands without explicit approval. Never claim tests passed without observed execution. No hardcoded secrets. Do not expose demo bypass or production forced outcome.

## Work sequence
0. Audit repo, tool versions, environment; create implementation checklist and record architecture decisions. If no repo, scaffold. Keep package reference files.
1. Prototype: build all six screens, states, responsive and accessible, asset preview. Match reference. Use isolated mock fixture. Run browser tests and capture screenshots at 390x844, 360x740, 768x1024, 1440x900.
2. DB/API: apply reviewed migration only to disposable local/test DB; implement session, terms, eligibility, transaction, recovery, import preview/commit, campaign config; test concurrency against real PostgreSQL.
3. Admin: dashboard, customer/import, rewards, winners/claims, settings, admin access/audit; role gates server-side, versioned updates, export protection.
4. Isolated internal demo: synthetic fixtures and outcome selection, replay/reset, same components, visible simulation label. Build production without demo endpoints.
5. QA: implement all tests in tests/acceptance.csv, unit/integration/e2e, security checks, load test using approved peak only; record unresolved items and risks. Run lint, typecheck, build, tests; fix failures, rerun.
6. Deliver: source, migrations, .env.example, setup/deploy/rollback runbook, seeded test accounts via safe local mechanism, test report with actual outcomes, screenshots and open decisions. No production deployment.

## Proposed project layout
src/app/(customer)/c/[slug]/...; src/app/admin/...; src/app/api/v1/...; src/components/{campaign,admin,shared}; src/server/{auth,db,eligibility,rewards,imports,claims,audit}; src/themes/registry.ts; public/themes/; tests/{unit,integration,e2e}; separate demo app/build target. Keep campaign-specific content in config/DB. Use transaction-aware services and explicit authorization.

## Done means
Working local application with six customer screens, full listed admin modules, isolated demo, DB schema/migrations, idempotent draw and claims verified under contention, responsive/accessibility and security tests, and reproducible setup. Production readiness is separate: approved decisions and UAT sign-off required. If blocked, complete independent tasks, report precise blocker and never replace with fake pass.


PREMIUM V2 DESIGN OVERRIDE (14 Dec 2026): use theme.christmas.json and prototype/index.html as visual source of truth. The live tree and gift art must use *-realistic.webp; legacy SVG sprites are deprecated. Keep the original six screen flow and production security/business rules unchanged. See docs/03-design-assets.md and reference/prototype-*.png.

FESTIVE V4 OVERRIDE (17 Dec 2026): the Christmas theme is red/green/gold (config/theme.christmas.json, public/themes/christmas-v4/). The customer flow has SEVEN screens: a mandatory non-skippable opening animation and a mystery coupon that the customer must tap before the reward is shown. The draw API returns a sealed handle; the reward is released only by the idempotent reveal endpoint. Security and business rules above are unchanged. See docs/15–18.

SECRET SANTA A4 OVERRIDE (20 Dec 2026): the Christmas theme now uses the supplied "A4 Champagne Terrace" asset pack (cream terrace, cognac / ivory / walnut gifts, champagne gold, forest-green display type). It replaces the red/green/gold palette of the V4 override; the seven-screen flow, sealed draw and all security and business rules are unchanged. Landing, selection and opening use full-stage scenes from the theme manifest (`assets.scenes`); do not layer the old tree, garland or snow-floor over them. See docs/19-secret-santa-a4.md and reference/secret-santa-a4/.

N8TH SECRET SANTA BRIEF (20 Dec 2026): the marketing brief is implemented as the MOCK campaign `n8th-secret-santa` (config/campaign.n8-secret-santa.mock.json). It verifies by phone + N8 Nickname through the per-campaign setting `verifyBy: NICKNAME`; this overrides "No nickname" for that campaign only and is recorded as a conflict in docs/05. Rewards may carry a release window and a daily cap; the `TO_NO_REWARD` policy keeps the briefed win rates absolute. The prize table and its totals must never reach the public client. All other constraints above are unchanged. See docs/20-n8th-secret-santa-brief.md.

MARKETING REVIEW (22 Dec 2026): applies to the MOCK campaign `n8th-secret-santa` only, see docs/21-marketing-review-22dec.md. Dates 24 Dec 2026 – 1 Jan 2027. Under `TO_NO_REWARD`, when a prize is configured but none can go out right now, the draw is "no prize" and uses the chance; this overrides "No eligible pool = no deduction" for such campaigns only (every other campaign, and a campaign with no configured prize, keeps the rule). Customers who verify by nickname are not shown the internal ID. Sound is synthesised in the browser (`src/lib/sound.ts`), starts on the first tap and has a mute button. Draws are queued in `sheet_outbox` and sent to the marketing sheet only when `SHEET_WEBHOOK_URL` and `SHEET_WEBHOOK_SECRET` are set; never log the rows.

PHONE-ONLY MEMBERS (23 Dec 2026): applies to the MOCK campaign `n8th-secret-santa` only, see docs/22-phone-only-members.md. The supplied member data holds phone numbers only, so the campaign verifies by the registered mobile alone (`verifyBy: PHONE`); this replaces the nickname rule of the 20 Dec brief for that campaign and is recorded in docs/05. Phone-only members get an internal `TEL-…` ID derived from the phone; never show it to customers. Real member files stay outside the repository and are never loaded into a development database; `scripts/phones-from-deposits.mjs` prints counts only. The verify screen also asks for a nickname (`collectNickname`): it is stored but never decides eligibility. Where the data has an account ID for a phone it is stored as the member ID.
