# Delivery, testing and release gate
Source target dates: 11 Dec 2026 first draft, 15 Dec 2026 delivery, launch not confirmed. Four calendar days is aggressive for production-grade implementation: prioritize prototype and correctness, not unchecked feature count. No effort guarantee.

| Phase | Target output | Gate |
|---|---|---|
| P0 | Repo audit, decisions, dependency lock, local env | source understood, no real credentials |
| P1 | six screens + mock data, visual QA and recovery simulation | demo flow, mobile/desktop, reduced motion |
| P2 | migrations, terms, verify, draw, recovery, import | actual PostgreSQL integration and last-stock/idempotency tests |
| P3 | admin modules and separate internal demo | RBAC, export, claim audit, isolation |
| P4 | full regression, security, load and release package | UAT + stakeholder approvals + rollback rehearsal |

## Test execution (Claude to implement)
Use unit tests for mobile normalize, exact ID match, weights, state gates, import parsing and export injection. Integration tests using disposable real PostgreSQL for transaction rollback, simultaneous calls, row constraints, version conflict and claim transitions. Playwright on Chromium/WebKit/mobile emulation and actual iOS Safari/Android Chrome for release; screenshots at reference dimensions; test keyboard and reduced motion. Use synthetic fixtures only. For traffic, estimate peak from stakeholder inputs, then run staged load with measured p95 latency, errors, DB pool/lock wait, inventory invariants. 1k–10k total users is not a concurrency target. No invented pass counts.

## Deployment/runbook (proposed)
Local `npm ci`, env setup, disposable DB migration, explicit synthetic seed, `npm run dev`, lint/typecheck/test/build. Claude must write exact commands for chosen repo. Use separate local/staging/prod and demo credentials and DBs; enable HTTPS, shared rate limiter, admin auth, backups/PITR, secret rotation, logs redacted, error monitoring, DB pool size/limits, feature flags and health endpoints. Publish campaign disabled first. Rehearse restore and roll back application version; do not down-migrate/destructively delete committed winners. Pause campaign on incident, preserve transactions, reconcile draws/claims from DB. Verify no demo route, no forced outcome and no fake credentials in production artifact. Go-live only after approval.

## Release checklist
- Approved actual rules/settings/terms/privacy/CI/CS SOP and security decision; dates in Asia/Bangkok display, UTC storage; approved production data import reconciled.
- All critical tests in acceptance.csv executed and evidenced; no P0/P1 blockers; test actual devices and approved peak.
- Roles and export permission reviewed; retention and access policy; monitoring and backups ready; operation/CS trained.
- Owner approval and rollback/maintenance procedure confirmed. Source + migrations + fixtures + asset license/provenance + deploy guide + test report handed over. No production activation by Claude.

## V4 additions to UAT (17 Dec 2026)

Check these on real phones before sign-off, in addition to the list above:

1. Theme: every customer screen is red, green and gold; nothing purple remains.
2. Seven screens appear in order: landing, terms, verify, choose gift, opening, mystery coupon, result.
3. The opening animation plays for about four seconds and cannot be skipped by tapping.
4. The mystery coupon shows no reward and stays closed until it is tapped, however long the customer waits.
5. One tap opens it; tapping twice does not change the reward or use another chance.
6. Close or refresh the page during the opening, on the coupon and after the result: the same reward and the same
   Reference ID come back, and the remaining chances are unchanged.
7. Phone setting "reduce motion": the animation is replaced by a still picture, and the coupon tap is still needed.
8. Admin: the winner appears in the winner list once the box is chosen; claims work as before.

Evidence from the automated run is in `docs/18-v4-final-qa-report.md`.
