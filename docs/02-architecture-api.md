# Architecture, API and transaction contract (proposed)
## Components
Customer browser → HTTPS / application server → terms/verification/session → draw service → PostgreSQL. Admin browser → admin auth + permission checks → import/reward/claim/config services → same production DB. Demo deployment → internal auth → mock repository or separate DB; no prod credentials/network access. Shared presentation components accept theme manifest + view model, not direct DB or RNG. Use server-side session store / signed opaque cookie (HttpOnly, Secure in HTTPS, SameSite=Lax or stricter); rotate after verify, short TTL, CSRF controls on mutations and origin checks. Use separate cookies and hosts for admin and demo. No-store for PII pages/API; no service-worker caching. Request IDs do not encode customer IDs.

## API contract
All paths proposed `/api/v1`; campaign path parameter `slug` maps to server-resolved campaign ID. JSON except upload/export. Response success `{data:...}`, error `{error:{code,message,requestId}}`; never leak SQL or phone matching details. 401 expired, 403 unauthorized/terms, 409 state conflict, 422 validation, 429 rate-limit, 503 unavailable; no eligibility enumeration in verification response.
| Method/path | Request | Response / constraints |
|---|---|---|
| GET /campaigns/:slug | — | Public approved title, status, dates, theme, terms version, approved copy; no pool weights or inventory |
| POST /campaigns/:slug/terms | version, accepted=true | session-bound acceptedAt, no client timestamp |
| POST /campaigns/:slug/verify | brandId, mobile | verified owner session + remaining/history flag, generic failure; rate limit IP/session + keyed identifier hash |
| GET /campaigns/:slug/me | — | remaining, next intent/recovery state, safe own summary |
| POST /campaigns/:slug/draw | intentId, giftId; Idempotency-Key header | reference, outcome/reward, remaining; giftId presentation only, scoped to verified owner; retry same intent returns same committed draw |
| GET /campaigns/:slug/results | — | authenticated own history (no-store) |
| GET /campaigns/:slug/results/:reference | — | own verified result including full mobile/Brand ID only after authorization |
| GET /admin/campaigns/:id/dashboard | date filter | aggregated metrics |
| POST /admin/campaigns/:id/imports/preview | multipart files + column map | batch, totals, row issues; store securely with TTL; no raw values in logs |
| POST /admin/imports/:batch/commit | preview version | idempotent commit, revalidate under transaction; audit |
| GET /admin/imports/:batch/errors | — | permission-controlled escaped CSV |
| GET /admin/campaigns/:id/customers | filters, cursor | mask PII by default, paginate; detail permission |
| PATCH /admin/eligibilities/:id | new total, expected version, reason | authorized audited adjustment; total >= used |
| GET/POST /admin/campaigns/:id/rewards | reward config | list/create; computed effective odds |
| PATCH /admin/rewards/:id | expected version, changed fields, reason | transaction + lock order, audit/config version; reject invalid stock |
| GET /admin/campaigns/:id/winners | filters, cursor | paginated redacted list |
| GET /admin/winners/:reference | — | CS authorized verified detail |
| PATCH /admin/winners/:reference/claim | status, expected version, reason | allowed transition, atomic audit, no inventory refund |
| GET /admin/campaigns/:id/winners/export | filters | export permission, audit; streamed/safe CSV or XLSX, no formula injection |
| GET/PATCH /admin/campaigns/:id/settings | version + config | version check + publish gate; approved terms immutable |
| GET /admin/campaigns/:id/audit | filters, cursor | restricted, redacted |

Admin auth routes from selected library; demo endpoints live only in isolated deployment and accept mock input. Use schema validation, request body and file size limits, authorization on every endpoint, campaign scope not inferred from UI role.

## Draw transaction — correctness above speed
Proposed simple first release: serialize all allocation-affecting writes on campaign row (single campaign, benchmark approved peak; optimize only after tests). All admin reward/stock/config writes and eligibility adjustments lock campaign then eligibility/reward rows consistently; no external calls while locked. Use PostgreSQL transaction and parameterized SQL. Never use Math.random. Use integer weights and Node crypto.randomInt(totalWeight) within safe library bounds; reject overflow/zero weight. Example A60/B30/C10 locked C gives A 66.67%, B 33.33% only if renormalization approved. Actual outcome policy pending; no reward is explicit outcome type with approved weight, not fake coupon/stock.

1. Validate session/campaign ownership and payload. Begin; lock campaign (`SELECT ... FOR UPDATE`). Read matching existing draw by intent or idempotency key after ownership check; return same result even if campaign ended or terms changed after original commit. If key reused with different intent reject conflict. Check campaign active window using DB time, approved config, latest terms accepted, eligibility status.
2. Lock eligibility; resolve intent with exact chance_no=used+1. Server creates a stable intent per next chance; unique (campaign,customer,chance_no). Multi-tabs receive same pending intent. If intent already committed, return same outcome. Never generate fresh intent on retry; explicit next-gift action only after showing result; acknowledge result to permit issuing next intent. If expired but no committed draw, refresh same chance intent safely; stale intent must not allocate subsequent chance.
3. Query reward pool under campaign lock: active, unlocked, weight>0, stock_remaining>0; visibility alone does not control eligibility. Include explicit no-reward outcome only if approved. Empty eligible outcome -> rollback/no deduction. Read reward config version and snapshot including eligible weights/stock and rule version, then cryptographic weighted draw.
4. For coupon: conditional decrement stock >0 (exactly one row), then conditional increment used < total (exactly one). For approved no-reward: no stock mutation, increment used. Insert draw/reference with unique keys, mark intent committed and write redacted audit in same transaction. On conflict, rollback and re-read committed draw scoped to owner; do not reroll automatically. Reference is random high entropy + unique, not auth credential.
5. Commit before returning outcome; animation only after response. On timeout after commit, request same intent/key or GET recovery returns same draw. On failure before commit rollback all mutations; client checks outcome before retry. Tests must inject errors before/after commit and simulate multiple tabs/last stock.

## Stock & config
Stock total and remaining nonnegative, remaining <= total; issued = total - remaining in baseline (no refunds). Admin adjusts total while preserving issued count; cancellation does not return inventory. All config changes include version, actor, reason, timestamp. Immutable draw snapshot stores display value and terms/conditions to preserve claim history. Use a single server transaction for claim transitions with expected version to prevent duplicate delivery.

## Security and privacy
Brand ID + phone knowledge is low-assurance verification, not OTP. Require management security sign-off; support optional stronger verification later. TLS, server-side RBAC, CSRF, secure cookies, CSP, dependency scan, sanitized text (no raw HTML from settings), no PII URL/logs/telemetry, short session TTL, export ACL/audit/retention, encrypted DB storage/backup, least privilege service credentials, safe Excel import/export, secrets only env. Rate limit shared store not process-memory in production; use generic errors and audit aggregate abuse events. Admin CS detail requires explicit permission. Never use screenshot as sole claim proof. Production activation checklist must be enforced server side, not only UI.

Recovery nuance: a fresh post-end re-verification is allowed only for an existing eligible owner's committed history within approved claim/retention window; it never issues new intents. Check current privacy/terms policy for recovery and record sign-off. Session rotation must transactionally bind pre-verification terms acceptance to verified customer/new session or preserve a verified acceptance link. Add explicit `POST /campaigns/:slug/results/:reference/acknowledge` to permit next chance after rendering result; repeat ACK is idempotent. Production activation checks all fields in `config/production.required.json` and approved values (schema CHECK alone is insufficient).
