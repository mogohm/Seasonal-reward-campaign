# Development progress checklist

Status on 2026-12-11. "Done" means implemented and exercised by the tests in `docs/09-test-report.md`.

| Phase | Item | Status |
|---|---|---|
| 01 Audit & setup | Handover package read (docs, schema, fixtures, PPTX text, prototype, reference images) | Done |
| | Next.js 16 / React 19 / TypeScript strict project, lint, typecheck, scripts | Done |
| | Local real PostgreSQL without Docker, migrations, guarded seed | Done |
| 02 Customer UI | Six screens (landing, terms, verify, gifts, opening, result) from the supplied assets, no device chrome, no screenshot backgrounds | Done |
| | States: coming soon, ended, maintenance, not found, loading, validation, generic verify error, no chances, pool unavailable, network recovery, session expired, result history | Done |
| | Responsive 360–1440, reduced motion, keyboard operation, focus indicators | Done (no assistive-technology audit) |
| 03 Database & API | Baseline schema as migration 0001, application migration 0002, immutability triggers | Done |
| | Customer API (campaign, terms, verify, me, draw, results, acknowledge, logout) | Done |
| | Admin API (auth, campaigns, dashboard, imports, customers, eligibility, rewards, winners, claims, export, settings, terms, audit, access) | Done |
| 04 Reward engine | Server-only weighted draw with cryptographic RNG, atomic stock/chance/snapshot/audit | Done |
| | Idempotency, per-chance intent, acknowledgement before next intent, DB uniqueness, no-pool-no-deduction | Done |
| 05 Admin back office | Login, overview, customers + import wizard + history, rewards, winners & claims, settings + readiness + decision register, users & audit | Done |
| | Campaign-scoped RBAC (OWNER, OPERATION, CS, AUDITOR, additive EXPORTER), masked PII, audited reasons | Done |
| 06 Isolated demo | Separate build target, access gate, in-browser mock store, forced outcome, reset/replay, capture mode, persistent watermark | Done |
| 07 Security & performance | CSRF, headers/CSP, rate limits, injection/XSS/IDOR tests, artifact isolation check | Done |
| | Load test against an approved peak (T40) | **Blocked** — no approved target (D09). Exploratory run only. |
| 08 Integration / UAT | Automated end-to-end suite on 5 viewport/engine projects, screenshots at 390×844, 360×740, 768×1024, 1440×900 | Done |
| | Business UAT with stakeholders, real-device testing | **Not done** — needs people and devices |
| 09 Bug fix & regression | Defects found by tests fixed (test report §4); full regression re-run green | Done |
| 10 Local release & docs | `.env.example`, implementation notes, runbook (setup / release / rollback), test report, evidence logs | Done |
| 11 Premium V2 visual upgrade (14 Dec 2026) | Six customer screens moved to the realistic WebP art, layered opening animation, CSS ticket; full regression re-run green (`docs/11-premium-v2-visual-upgrade.md`) | Done — design-owner sign-off pending |
| 12 V3 design + workflow correction (14 Dec 2026) | Returning-customer routing corrected (result is acknowledged when displayed), six screens re-composed to the V3 board, history moved to its own view, contrast measured and fixed; full regression re-run green (`docs/14-final-design-workflow-report.md`) | Done — visual approval pending |
| 13 V4 festive red/green/gold theme, seven-step journey, mandatory opening, mystery coupon (17 Dec 2026) | Done — visual approval pending | docs/15–18, IMAGE_GENERATION_REQUESTS_V4.md |
| 14 Secret Santa "A4 Champagne Terrace" asset pack: cream/cognac/gold theme, scene-based landing, selection and opening (20 Dec 2026) | Done — visual approval pending | docs/19-secret-santa-a4.md, reference/secret-santa-a4/ |
| 15 Marketing brief "N8TH Secret Santa": mock campaign, release window + daily cap + TO_NO_REWARD, phone + N8 Nickname verification, nickname import, sheet-format export (20 Dec 2026) | Done as MOCK — business approval pending | docs/20-n8th-secret-santa-brief.md, docs/05 |
| 16 Marketing review of 22 Dec 2026: dates, logo, backgrounds, music + sound effects, verify/result changes, "no prize" when nothing can go out, collection-sheet queue | Done as MOCK — sheet script not run against the real sheet; business sign-off pending | docs/21-marketing-review-22dec.md, docs/evidence/n8r2-*.log |
| | Deployment to any shared environment | **Not done** — requires explicit approval |

## Blocked on business decisions (production activation is refused until these are recorded)

D01 chances per person · D02 guaranteed vs no-reward · D03 real rewards, stock, weights · D04 redistribution policy ·
D05 import file format and limits · D06 duplicate/same-mobile policy · D07 brand assets, copy, dates ·
D08 CS URL and claim SOP · D09 stack, peak, verification strength, TTL and rate limits ·
D10 terms, privacy notice, retention, UAT sign-off, launch approval.

## Open engineering items before production

1. Replace or approve the built-in password login for admins (SSO/MFA).
2. Decide on the `exceljs` advisories (accept, replace, or CSV-only imports).
3. CSP nonces instead of `'unsafe-inline'`.
4. Confirm the reverse proxy overwrites `x-forwarded-for`.
5. Retention/purge job once the retention policy is approved.
6. Real-device, accessibility and independent security testing; T40 on a production-like environment.
