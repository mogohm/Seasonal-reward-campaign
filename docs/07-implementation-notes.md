# Implementation notes

What was built, how it maps to the handover documents, and where the implementation deviates from them.
Everything runs locally on synthetic data. Nothing has been deployed.

## 1. Three modules, one codebase, two build artifacts

| Module | Where | Build |
|---|---|---|
| Customer campaign website | `src/app/c/[slug]/*`, `src/components/campaign/*`, `/api/v1/campaigns/[slug]/*` | production (`npm run build` → `.next`) |
| Admin back office | `src/app/admin/*`, `src/components/admin/*`, `/api/v1/admin/*` | production (same artifact; host it on a separate internal hostname) |
| Isolated internal demo | `src/app/*.demo.tsx`, `src/app/api/demo/*`, `src/demo/*` | demo (`npm run demo:build` → `.next-demo`) |

`next.config.mjs` switches `pageExtensions` by `APP_TARGET`. In the production build, files named `*.demo.ts(x)` are
not routes, so the forced-outcome studio and its endpoints do not exist in the production artifact. In the demo build
only `*.demo.*` files are routes, so the demo artifact has no customer API, no admin, and no database code.
`npm run verify:artifact` scans both artifacts and fails if either rule is broken or a local secret value is embedded.
ESLint additionally forbids production code from importing `src/demo/*` and demo code from importing `src/server/*`.

The demo keeps its whole "store" in the browser tab of an authorised user (`src/demo/mock-gateway.ts`). It has no
database and makes no request to any production API. Its server side is only an access gate (shared access code →
signed, HTTP-only, 8-hour cookie; fail-closed when not configured; attempts limited per address).

## 2. Seasonal reuse

- A season is a manifest: `config/theme.<name>.json` (colour tokens, asset paths, gift count, animation time) plus assets
  in `public/themes/<name>/`. `src/themes/registry.ts` validates each manifest (local allow-listed asset paths only).
- A campaign row selects a theme key and carries its own copy, dates, terms, rewards and policies. Core flow, draw
  engine, import and admin code contain no season-specific logic.
- The customer screens talk only to the `CampaignGateway` interface (`src/lib/types.ts`). Production uses the HTTP
  gateway; the demo uses the in-memory mock. The same six screens render in both.
- Proof: `config/theme.sample-newyear.json` is a second sample theme; the e2e suite runs the full flow on a campaign
  that uses it (acceptance T43).

## 3. Reward allocation (server only)

`src/server/rewards/draw.ts`, one PostgreSQL transaction per draw:

1. Lock the campaign row (`FOR UPDATE`): draws for a campaign are serialised, which also gives a consistent view of
   configuration, stock and the customer's chances.
2. Replay check by intent, then by idempotency key: a repeated request returns the committed result.
3. Validate: campaign active inside its window (database clock), current terms accepted, eligible, chance left,
   previous result acknowledged, intent belongs to this customer and chance.
4. Build the pool from rewards that are active, unlocked, weight > 0 and stock > 0. Empty pool → stop, nothing deducted.
5. Pick with `crypto.randomInt` over integer weights (plus the explicit no-reward weight only in `ALLOW_NO_REWARD` mode).
6. Conditional updates (`stock_remaining > 0`, `used_chances < total_chances`), insert the draw with immutable
   reward/pool snapshots and config version, write the audit event, commit.

Database constraints back the service logic: unique (campaign, customer, chance), unique intent, unique idempotency key,
check constraints on stock and chances, and triggers that make draws (except claim status), terms versions, audit events
and claim history immutable. The client sends only an intent id and which box was tapped (presentation only); the
request schema is strict, so a client-supplied reward or outcome is rejected.

## 4. Unconfirmed business decisions

No real rule, date, URL, reward or weight is hardcoded. Each pending decision (D01–D10) is a nullable setting in
`campaigns.config` or a campaign column, editable in Admin → Settings. `evaluateReadiness` (server side) mirrors
`config/production.required.json` plus the decision register and blocks `ACTIVE` until everything is present with an
approver, date and evidence. A campaign flagged `mock: true` is hidden from the public and cannot be activated when
`APP_ENV=production`. The local seed uses clearly labelled mock values ("MOCK — NOT APPROVED", `cs.example.invalid`,
reference prefix `MOCK`) and the customer UI shows a "ข้อมูลตัวอย่าง" badge for mock campaigns.

Development defaults that still need sign-off are environment variables, listed in `.env.example` (session TTLs, rate
limits, import limits).

## 5. Deviations from the handover documents

| Topic | Handover | Implemented | Reason |
|---|---|---|---|
| Admin authentication | "auth library / SSO" (stack not approved, D09) | Own minimal implementation: scrypt password hashes, opaque session tokens stored as SHA-256, Strict cookie, DB-backed throttling | Works locally with no external service. Replace with the approved SSO/IdP before production; `auth_subject` already models an external subject. No MFA yet. |
| Eligibility adjust endpoint | `/admin/eligibilities/{customerId}` | `/api/v1/admin/campaigns/{id}/eligibilities/{customerId}` | Every admin permission is campaign-scoped; the campaign id must be in the path to authorise. |
| Rate-limit store | Redis suggested (`RATE_LIMIT_STORE_URL`) | PostgreSQL table with HMAC-hashed bucket keys | One dependency fewer; shared across instances. Revisit if the approved peak (D09) makes it a bottleneck. |
| Draw serialisation | Row locks on eligibility + reward | Campaign-row lock plus conditional updates | Simplest scheme that is provably free of double allocation and deadlock; measured throughput is in the test report. Revisit against the approved peak. |
| Demo isolation | "separately deployed or isolated mock store" | Both: separate build artifact and an in-browser mock store | Strongest option available without infrastructure. |
| CSV/XLSX library | not specified | `exceljs` 4.4 (XLSX), own strict CSV parser | See known risks. |
| Schema | `db/schema.sql` | `db/migrations/0001_baseline.sql` is that file unchanged; `0002_application.sql` adds admin credentials/sessions, import staging rows, rate limits, audit role/request columns, immutability triggers, indexes | Needed by the application; additive only. |
| CS deep link | "open official CS URL" | Opens the configured https URL only for non-mock campaigns; mock/demo shows a notice instead | No real URL exists yet (D08). |

No conflict between the PPTX and the docs required inventing a rule; open points are listed in
`docs/05-pending-decisions.md` (addendum).

## 6. Security summary

- Server-side authorisation on every admin endpoint (`requirePermission`), deny by default, denied attempts audited.
  The UI hides what a role cannot use, but is never the control.
- PII: Brand ID and mobile are full only on the verified customer's own result screen and in the audited CS winner
  detail. Lists, logs, audit entries and other roles get masked values. Export needs the additive EXPORTER grant.
- No PII or reference id in URLs. Forms are POST-only and their submit buttons stay disabled until the page is
  interactive, so a tap before hydration cannot put identifiers in the address bar (found by the WebKit e2e run and fixed).
- CSRF: every mutation needs the `X-Requested-With: fetch` header and a same-origin `Origin`; cookies are HTTP-only,
  SameSite Lax (customer) / Strict (admin, demo).
- Verification failures return one generic message; attempts are throttled per IP, session and identifier.
- Headers: CSP, `frame-ancestors 'none'`, `nosniff`, `no-referrer`, HSTS in production builds, `no-store` on customer,
  admin and API responses.
- Imports: type/size/row limits, files parsed in memory and never stored, formula cells rejected, preview rows purged.
  Exports: every cell neutralised against formula injection and written as text.

## 7. Known risks and limits

1. **`exceljs` transitive advisories** — `npm audit` reports 8 issues (6 moderate, 2 high) in `exceljs` 4.4's
   dependencies (`unzipper`, `uuid`, `rimraf`/`glob`). The only automatic fix downgrades `exceljs` to 1.7. Exposure is
   limited to authenticated OPERATION/OWNER uploads, parsed in memory with size limits and nothing extracted to disk.
   Decide before production: accept, replace the library, or restrict imports to CSV.
2. **CSP allows inline script/style** (`'unsafe-inline'`), which Next.js needs without a nonce pipeline. Tightening to
   nonces is recommended before production.
3. **Client IP** comes from `x-forwarded-for`. The production proxy must overwrite that header, otherwise per-IP rate
   limits can be evaded.
4. **Verification assurance is low by design of the brief** (Brand ID + phone). OTP or stronger verification is
   decision D09 and is not implemented.
5. **Performance is not signed off**: there is no approved peak. Local measurements are informational (test report).
6. **Import preview rows** hold Brand ID/phone in the database until commit or expiry (default 60 minutes); they are
   protected by database access control only, not application-level encryption.
7. **No real-device testing**: iOS Safari is approximated with Playwright WebKit, Android Chrome with Chromium mobile
   emulation.
8. The demo JavaScript bundle is a static file, so someone who can reach the demo host can download it without the
   access code. It contains only mock data. Keep the demo host on the internal network as well.
9. `AGENTS.md` and `next-env.d.ts` are generated by Next.js, not hand-written.

## V4 (17 Dec 2026) — festive theme, mandatory opening, mystery coupon

| Area | Change | File |
|---|---|---|
| Theme | New tokens (`green`, `emerald` optional), V4 asset set, `animationMs` 4000, `revealMs` 1100, optional `garland`, `mysteryCoupon`, `couponBack`, `bow` assets | `config/theme.christmas.json`, `src/themes/registry.ts`, `public/themes/christmas-v4/` |
| Asset pipeline | Offline re-grade of the V2 masters per material | `scripts/build-festive-v4-assets.mjs` |
| Journey | State table with guarded transitions; `advance`, `enter`, `resume` in the flow context | `src/components/campaign/journey.ts`, `flow.tsx` |
| Screens | Opening without any control; new coupon screen; result unchanged in content | `src/components/campaign/screens-draw.tsx`, `campaign.css`, `src/app/c/[slug]/coupon/page.tsx` |
| API | Draw answers with a sealed handle; new `POST /results/<reference>/reveal`; `GET /me` status `REVEAL_PENDING`; acknowledge refuses a sealed draw | `src/server/rewards/draw.ts`, `results.ts`, `src/app/api/v1/campaigns/[slug]/results/[reference]/reveal/route.ts` |
| Database | `draw_intents.revealed_at` + check constraint (additive) | `db/migrations/0003_coupon_reveal.sql` |
| Demo | Mock gateway seals and reveals like production | `src/demo/mock-gateway.ts`, `studio.tsx` |

Not changed: the draw transaction (RNG, stock, chance, audit), eligibility, import, claims, admin modules, auth.

Why the reveal flag is on `draw_intents`: `draws` rows are immutable by trigger, and "revealed" is delivery state
like `acknowledged_at`, which already lives there.

Why the draw answer no longer contains the reward: with a mandatory coupon tap, sending the reward at draw time
would put it in the browser (network tab, memory) before the customer is meant to see it.
