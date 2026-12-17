# Requirements / Source traceability
Source: original deck pages 1–21. Confirmed scope below; proposed implementation details are marked explicitly.
## Goal (pp.1–3, 16, 19)
One brand; estimated total participants 1,000–10,000 (not concurrency). First Christmas 2026; mobile-first, reusable shared core for New Year, Chinese New Year, Songkran. No automatic sync, automated coupon fulfillment, theme visual builder or full 3D in phase 1. Three surfaces: public customer, operation admin, isolated internal demo. First prototype target 11 Dec; delivery target 15 Dec; launch only after approval.

## Customer flow (pp.3–7)
| Screen / proposed route | Contents & actions | Server/state rules |
|---|---|---|
| 01 `/c/[slug]` | Logo, title, hero, date range, coupon overview, Join, Terms | Read approved campaign config; coming soon/ended/maintenance disables Join |
| 02 `/terms` | Full versioned terms + privacy notice; unchecked acceptance; continue | Require explicit accept; scroll-to-end proposed, accessible alternative; bind version/time to pre-verification session |
| 03 `/verify` | Brand ID string, mobile tel; loading/error | Normalize mobile; pair must match same customer; current terms, active and eligibility required; generic error; rate limit; verified session rotation; if no chances recover prior results |
| 04 `/gifts` | Remaining count; tree and 5–7 gifts (proposed: six); keyboard/touch buttons | Every gift same pool; choose submits draw intent, disable repeats; server authoritative |
| 05 `/opening` | Split body/lid, glow, confetti, 1–2s animation | Only after server commit; no client RNG; recover committed result on refresh/network loss; skip animation for reduced-motion |
| 06 `/result` | Voucher name/value/conditions, full Brand ID and mobile, reference, copy, capture instructions, CS CTA, return home/history | Only verified owner sees result; no PII URL; if remaining chances and no pending recovery may return for next explicit intent; do not auto-draw |

## Public states & copy (proposed Thai strings)
COMING_SOON: กิจกรรมกำลังจะเริ่ม / ENDED: กิจกรรมสิ้นสุดแล้ว / MAINTENANCE: ระบบกำลังปรับปรุง / INVALID_VERIFICATION: ไม่สามารถยืนยันสิทธิ์ได้ กรุณาตรวจสอบข้อมูลและลองใหม่ / NO_CHANCES: คุณใช้สิทธิ์ครบแล้ว ดูผลรางวัลเดิมได้ / POOL_UNAVAILABLE: ขณะนี้ไม่สามารถเปิดกล่องได้ สิทธิ์ของคุณยังคงอยู่ / NETWORK: การเชื่อมต่อขัดข้อง กรุณาตรวจสอบผลอีกครั้ง / TERMS_REQUIRED: กรุณาอ่านและยอมรับเงื่อนไข / NO_REWARD only if approved explicit outcome: ครั้งนี้ไม่ได้รับคูปอง. Never promise every user wins unless approved.

## Admin modules (pp.9, 11, 13–14, 17)
- Dashboard: eligible customer count, distinct participants, used chances, coupon draws, remaining stock; campaign filter; metric definitions: participants=count distinct draw customer; draws=count committed draws; coupons=count reward outcomes; no-reward separate; current stock=sum available stock by reward, show locked separately. No PII in summary.
- Customers/Import: campaign, multiple XLSX/CSV uploads, column mapping, preview valid/invalid/conflict reasons, confirm immutable batch, idempotent file reimport; search customer ID/phone authorized; remaining/history; adjust total only with reason and audit, never below used.
- Rewards: name, coupon value as display text, conditions, image allowlist, tier, integer weight, stock, visibility, lock, active, effective probability. Changes versioned; stock updates cannot invalidate already issued quantities. Show current effective odds, not guaranteed outcomes.
- Winners/Claims: reference/ID lookup, filters, verified detail, Pending → Claimed/Delivered per approved SOP, authorized Cancelled with reason; no auto refund; exports and reconciliation.
- Settings: status, start/end, title/copy, theme, terms version, CS URL, reward mode, disclosure, approvals; future themes via manifest; no real config defaults.
- Admin Access/Audit: login, least-privilege RBAC, export restriction, record actor/action/version/reason; secure session, no demo override.

## Import rules (p.9)
Brand ID and Registered Mobile required, chances optional if approved default exists. Store strings; detect numeric Excel cells, scientific notation and lost leading zero (cannot infer original). Validate strict positive/nonnegative integer chances according to approved rule. Duplicate same ID+same phone+same entitlement: idempotent; divergent phone/chance -> conflict review, not auto overwrite. Proposed key: single brand ID; same phone across multiple IDs pending policy. Preserve used_chances and reward history. Preview bind file checksum + mapping + campaign + actor, commit checks current data and version. Allow explicit approved adjustments through separate audit event, not import silent increments. Limit file bytes, row count, parse safely, reject macros and formula cells; escape formula injection in exports. No real data in fixtures.

## Demo (p.15)
Internal login/protected deployment, mock brand/mobile/reward selection, reset/replay, same components/theme/animation; never production data, inventory, auth or endpoints. Persistent simulation watermark. Screenshot only for labelled mock media.

## Nonfunctional (pp.8, 12, 17–18)
HTTPS, session expiry, authorization, rate limiting, PII controls, atomic allocation, audit, error states, keyboard/reduced motion, iOS Safari and Android Chrome; test tablet/desktop. Actual peak, retention, OTP and exact CI pending. See other docs and acceptance CSV.
