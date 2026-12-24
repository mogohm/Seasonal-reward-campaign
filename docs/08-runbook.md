# Runbook — setup, release, rollback

Status: local development and test only. **No environment has been deployed.** Production deployment needs explicit
approval and the open decisions in `docs/05-pending-decisions.md`.

## 1. Requirements

- Node.js 22.12 or newer (developed on 24.18), npm 11.
- PostgreSQL 15 or newer with a **UTF8** database (Thai text). Local development needs no installation: the scripts
  start a real PostgreSQL 18 from the `embedded-postgres` package.
- Windows note: open the terminal with an upper-case drive letter path (`D:\...`), or use the npm scripts, which
  already work around a Vitest issue with lower-case drive letters.

## 2. Local setup

```bash
npm ci
npx playwright install chromium webkit   # once, for the browser tests

npm run db:start      # terminal 1: local PostgreSQL on 127.0.0.1:54329, data in .data/pg; writes .env.local
npm run db:migrate    # terminal 2: applies db/migrations/*.sql (refuses non-local databases)
npm run db:seed       # synthetic admins + MOCK campaign "christmas-mock"; local databases only
npm run dev           # http://localhost:3000
```

- Customer site: `http://localhost:3000/c/christmas-mock` — synthetic customer `00001234` / `0800000001`.
- Back office: `http://localhost:3000/admin` — accounts and the generated password are in `.data/local-accounts.txt`
  (`owner@`, `operation@`, `cs@`, `auditor@`, `cs-exporter@local.test`). Set `SEED_ADMIN_PASSWORD` to choose one.
- Demo: `npm run demo:dev` → `http://localhost:3200`, access code = `DEMO_ACCESS_CODE` in `.env.local`.
- Reset local data: stop `db:start`, delete `.data/pg`, start again, migrate, seed.

## 3. Checks

| Command | What it does |
|---|---|
| `npm run lint` / `npm run typecheck` | ESLint (incl. demo/production import isolation), TypeScript strict |
| `npm test` | unit + integration tests on a disposable real PostgreSQL |
| `npm run build` / `npm run demo:build` | production artifact `.next` / demo artifact `.next-demo` |
| `npm run verify:artifact` | fails if demo code is in `.next`, database code is in `.next-demo`, or a local secret is embedded |
| `npm run test:e2e` | builds both targets, starts a disposable stack (PostgreSQL, production :3100, demo :3200), runs Playwright on 5 viewport/engine projects, writes screenshots to `docs/screenshots/` |
| `npm run test:load` | exploratory load run against the built target with database integrity checks; result in `docs/evidence/load-test-result.json` |

Ports 3100 and 3200 must be free for the e2e and load runs.

## 4. Release procedure (staging first; production only with written approval)

Pre-conditions — all must be true:

1. Decisions D01–D10 signed off and recorded in Admin → Settings → Readiness (approver, date, evidence).
2. Approved SSO/identity provider or an approved decision to keep password login (see implementation notes §5).
3. `exceljs` advisory decision recorded (implementation notes §7.1).
4. Full check list in §3 green on the release commit; UAT sign-off recorded.

Steps:

1. **Database**: create a UTF8 database and a least-privilege application role. Take a backup/snapshot.
   Apply migrations with the deploy tool, or deliberately with
   `ALLOW_REMOTE_MIGRATE=I_HAVE_APPROVAL DATABASE_URL=... npm run db:migrate`. Migrations are additive and recorded in
   `schema_migrations`. Never run `db:seed` outside local/test (it refuses non-local databases).
2. **Production target**: `npm ci && npm run build && npm run verify:artifact` (the check needs both artifacts; build
   the demo too or run the check in CI where both exist). Run `npm run start` (or the platform equivalent) with
   `APP_ENV=production`, `DATABASE_URL`, `AUTH_SECRET` (≥ 32 random chars), `APP_BASE_URL=https://<public host>`.
   Optional: `SHORT_LINKS=rewards=<campaign slug>` serves that campaign at `/rewards` (read at build time; `/c/<slug>` keeps working) and the site root redirects to the first short link.
   Do not set any `DEMO_*` variable here.
3. **Hosts**: serve the customer site on the public host. Expose `/admin` and `/api/v1/admin` only on an internal
   hostname or behind the corporate network/VPN. The reverse proxy must set `x-forwarded-for` itself and terminate TLS.
4. **First admin**: create the first OWNER through the approved identity process (the local seed is not available in
   production). Further admins are granted in Admin → Users & Audit.
   While password login is the approved choice, `npm run setup:first-run` does this and step 5's first half in one go:
   `ALLOW_REMOTE_SETUP=I_HAVE_APPROVAL DATABASE_URL=... AUTH_SECRET=... SETUP_ADMIN_EMAIL=... SETUP_ADMIN_PASSWORD=<12+ chars> npm run setup:first-run`.
   It creates one platform administrator and the `n8th-secret-santa` campaign as a DRAFT from
   `config/campaign.n8-secret-santa.mock.json` (terms, eight prize tiers, dates, copy; flagged MOCK). It creates no
   members, records no approval and activates nothing; a second run changes nothing. The password is not printed.
   Members: see docs/22-phone-only-members.md (phone-only upload).
5. **Campaign**: create the campaign as DRAFT, enter the approved settings, publish the approved terms version, import
   the approved customer file (preview → review conflicts → confirm), configure rewards. The readiness page must show
   every item OK; only then can an OWNER set the status to ACTIVE. The server refuses activation otherwise.
6. **Demo target** (optional, internal only): separate deployment built with `npm run demo:build`, started with
   `APP_TARGET=demo`, `DEMO_AUTH_SECRET` (≥ 32 chars) and `DEMO_ACCESS_CODE` (≥ 12 chars) only. It must not receive
   `DATABASE_URL` or `AUTH_SECRET`, and should be reachable from the internal network only.
7. **Smoke test** on the deployed environment with a synthetic customer in a non-public test campaign: `/api/health`,
   landing, terms, verify, draw, result, admin login, winner lookup. Confirm `/api/demo/login` returns 404 on the
   production host.

## 5. Operations

- **Pause**: Admin → Settings → Readiness & Status → `PAUSED` or `MAINTENANCE`. Customers see a notice; no new draws;
  committed results stay readable.
- **Stop one reward**: Admin → Rewards → lock it. Remaining rewards share the odds; if none is left, draws stop without
  consuming chances.
- **Health**: `GET /api/health` (application + database). Logs are JSON lines with request ids; identifiers are redacted.
- **Audit**: Admin → Users & Audit. Entries are append-only (database trigger).
- **Housekeeping**: rate-limit buckets and expired import preview rows are purged opportunistically; no cron job is
  required for correctness. Expired session rows are inert and are kept (terms-acceptance evidence references them);
  how long to keep them, and all other personal data, is part of the retention decision (D10) — no purge job exists yet.

## 6. Rollback

- **Application**: redeploy the previous artifact. Migrations in this release are additive, so the previous version
  keeps working against the newer schema.
- **Campaign problem** (wrong reward/odds/terms): set the campaign to `PAUSED` first — this is immediate and safe.
  Committed draws are immutable by design and are never deleted or re-rolled; handle wrongly issued coupons through the
  claim status (`CANCELLED`, owner only, with reason — stock and chance are not returned automatically).
- **Database**: restore from the pre-release backup only if data is corrupt; this loses draws made after the backup, so
  pause the campaign and get owner approval first. There are no down-migrations.
- **Secrets**: rotating `AUTH_SECRET` only resets rate-limit buckets. To force everyone to sign in again, delete rows
  from `sessions` / `admin_sessions`.
