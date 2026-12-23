# Seasonal Reward Campaign — Claude Code Handover
Christmas 2026 • source: Seasonal Campaign website.pptx (21 slides)

## เริ่มตรงนี้
1. แตก ZIP ลงในโฟลเดอร์โปรเจกต์ใหม่ (หรือรวมเข้า repo เดิมโดยไม่เขียนทับโค้ดเดิม)
2. เปิด `prototype/index.html` ใน browser เพื่อทดลอง UI 6 ขั้นตอนด้วยข้อมูลจำลอง (offline ยกเว้น web font)
3. เปิด terminal ที่ root แล้วเรียก `claude` จากนั้นวางข้อความใน `START_CLAUDE.txt`.
4. ให้ Claude อ่าน `CLAUDE.md` และ docs ทั้งหมด แล้ว implement ตาม gates ทีละ phase; ห้าม deploy production อัตโนมัติ.

## Package map
- `CLAUDE.md`: ข้อบังคับสำหรับ agent และ definition of done
- `docs/01-requirements.md`: scope, screen-by-screen, admin, demo, source traceability
- `docs/02-architecture-api.md`: architecture, endpoints, data/security/transaction
- `docs/03-design-assets.md`: design tokens, component specs, asset usage
- `docs/04-delivery-uat.md`: phases, test and release gates
- `docs/05-pending-decisions.md`: decisions requiring sign-off
- `db/schema.sql`: proposed PostgreSQL baseline migration (not executed)
- `config/`: theme + mock campaign + production checklist
- `fixtures/`: synthetic customer imports and reward examples only
- `tests/acceptance.csv`: test inventory for Claude to automate
- `public/themes/christmas/`: generated winter background WebP + original SVG sprites, layers and frame
- `reference/`: original PPTX and seven exact embedded mockup images
- `prototype/`: functional local UI demo, no database, not production

## Status / limits
No production app, backend, deployment or load test is claimed. Actual CI, campaign dates, coupon rules, weights/stock, customer data, CS URL, privacy text, OTP and peak traffic are pending. Mock values do not imply approval. Target delivery in source is 15 Dec 2026, not a guaranteed launch. The raster background is AI-generated; separated tree/gift/ornament/coupon artwork is SVG authored for this package, not photorealistic AI render. Final asset/brand approval is required. Do not use this offline prototype to collect real customer data or issue actual rewards.

Offline prototype demo credentials: `00001234` / `0800000001` (synthetic). The demo reward selector is intentional; it is not production RNG. Reset/refresh clears this standalone prototype's in-memory state. Persistent recovery must be implemented in the production DB/API as specified. No backend endpoints or admin implementation are included in this preview; full admin requirements are in docs.


PREMIUM V2 DESIGN OVERRIDE (14 Dec 2026): use theme.christmas.json and prototype/index.html as visual source of truth. The live tree and gift art must use *-realistic.webp; legacy SVG sprites are deprecated. Keep the original six screen flow and production security/business rules unchanged. See docs/03-design-assets.md and reference/prototype-*.png.

---

## Implementation (added 2026-12-11)

The platform described by this handover is now implemented in this folder: customer campaign website, admin back
office and an isolated internal demo, on Next.js 16 + PostgreSQL. It runs locally on synthetic data only; nothing is
deployed and production activation is blocked until the pending decisions are signed off.

Quick start (details in `docs/08-runbook.md`):

```bash
npm ci
npm run db:start     # terminal 1 — local PostgreSQL, writes .env.local
npm run db:migrate && npm run db:seed
npm run dev          # http://localhost:3000/c/christmas-mock  and  /admin
npm run demo:dev     # http://localhost:3200 (internal demo, access code in .env.local)
```

| Document | Content |
|---|---|
| `docs/07-implementation-notes.md` | architecture, isolation of the demo, draw transaction, deviations, known risks |
| `docs/08-runbook.md` | setup, checks, release procedure, operations, rollback |
| `docs/09-test-report.md` | commands run, results per acceptance id T01–T45, load measurements, gaps |
| `docs/10-progress-checklist.md` | phase checklist, blocked items, open engineering items |
| `docs/11-premium-v2-visual-upgrade.md` | Premium V2 customer UI upgrade (14 Dec 2026): changes, screen comparison, verification |
| `docs/14-final-design-workflow-report.md` | V3 design + workflow correction (14 Dec 2026): root cause of the result-first routing, audit items, before/after, tests run |
| `docs/15-festive-v4-design.md` … `docs/18-v4-final-qa-report.md` | V4 (17 Dec 2026): red/green/gold theme, seven-step workflow, animation and reveal spec, final QA report |
| `docs/19-secret-santa-a4.md`, `reference/secret-santa-a4/` | Secret Santa A4 Champagne Terrace (20 Dec 2026): supplied asset pack, how each screen uses it, what was verified |
| `docs/21-marketing-review-22dec.md`, `db/migrations/0005_sheet_outbox.sql`, `src/lib/sound.ts`, `src/server/sheets/sync.ts` | Marketing review of 22 Dec 2026: new dates, logo, backgrounds, music and sound effects, result/verify screen changes, "no prize" when nothing can go out, collection-sheet queue and its Apps Script |
| `docs/20-n8th-secret-santa-brief.md`, `config/campaign.n8-secret-santa.mock.json` | Marketing brief "N8TH Secret Santa" (20 Dec 2026): mock campaign, prize release days and daily caps, phone + N8 Nickname verification, sheet export, open decisions |
| `IMAGE_GENERATION_REQUESTS_V4.md` | prompts, sizes and file names for purpose-made V4 art (no generator was available) |
| `artifacts/v4/` | V4 screenshots (mobile, desktop) and visual comparison boards |
| `docs/screenshots/v3/` | V3 before / after screenshots at five viewports and comparison sheets |
| `docs/evidence/v3-*.log`, `v3-contrast-390x844.json` | logs of the final V3 test run and measured text contrast |
| `docs/video/` | customer walkthrough recordings (mobile, desktop, returning customer); `before-v2/` keeps the previous ones |
| `v3-correction/` | the V3 correction package as received (audit, mock prototype, references); not part of the app |
| `docs/evidence/` | raw logs of the final test run |
| `docs/screenshots/` | screenshots at 390×844, 360×740, 768×1024, 1440×900 |

The "Status / limits" paragraph above describes the original handover package and is kept for reference.
