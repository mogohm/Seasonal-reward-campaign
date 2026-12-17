# Decision register — all pending until signed off (source p.20)
| ID | Owner | Required decision | Safe development default |
|---|---|---|---|
| D01 | Management | Total chances per person and adjustment policy | mock 1; no production default |
| D02 | Management | Guarantee coupon or explicit no-reward outcome | mock guaranteed only; production unset |
| D03 | Management | Actual rewards, values, conditions, stock, weight and budget | synthetic examples only |
| D04 | Management | Redistribute on lock/stockout or other approved policy | mock renormalize; production unset |
| D05 | Operation | Sample Excel, exact headers, source priority, file sizes | three fixture headers; conflict review |
| D06 | Operation | ID uniqueness, same mobile multiple IDs, default chances, duplicate semantics | preserve exact ID, conflict review; block ambiguous data |
| D07 | Marketing | Actual brand logo, purple CI, title/copy, coupon visuals, start/end, disclosure | supplied placeholder and art, dates unset in production |
| D08 | CS | Official CS URL, identity check/SOP, deadline, claim/cancel rules | no external link, mock claim only |
| D09 | Dev/security | Stack approval, deployment, peak, OTP/stronger verify, TTL/rate limits | proposed stack; low assurance not approved |
| D10 | Owner/legal/QA | Final T&C, privacy notice, retention, UAT criteria, launch approval | draft demonstration text only; activation blocked |

Record approver, approved value, date, version and evidence for every decision. Keep mock and production separate. In production never substitute mock value for missing field; validation returns a readiness report and refuses active state. Target delivery 15 Dec does not establish real campaign date; example 15–31 Dec and 300,000 baht / 20% in screenshots are illustrative, not confirmed.

## Addendum (implementation, 2026-12-11)
No decision above has been made by the implementation. Where the code needed a value, it is a setting, labelled mock or development default:

| Decision | How it is represented | Value used locally (not approved) |
|---|---|---|
| D01 | `config.defaultChances`, per-row chances in the import file | 1 |
| D02 / D04 | campaign `reward_mode`, `no_reward_weight`, `redistribution` | GUARANTEED / RENORMALIZE (both modes are implemented and tested) |
| D03 | `rewards` rows + `config.rewardConfigApproval` | `fixtures/rewards.mock.json` |
| D05 | `IMPORT_MAX_FILE_BYTES`, `IMPORT_MAX_FILES`, `IMPORT_MAX_ROWS`, `IMPORT_PREVIEW_TTL_MIN` | 5 MB, 10 files, 20,000 rows, 60 min |
| D06 | `config.importPolicy` (`sameMobileMultipleIds`, `allowZeroChances`) | CONFLICT review, zero not allowed |
| D07 | theme manifest, `config.copy`, `config.brandLogo`, campaign dates | placeholder logo (rejected by the production readiness check), sample copy |
| D08 | `config.csUrl`, `config.claimPolicy`; claim transitions in `src/server/claims/service.ts` | `https://cs.example.invalid/mock`; PENDING → CLAIMED → DELIVERED, cancel by owner only, no automatic stock return |
| D09 | session TTL and rate-limit environment variables, `config.securityPolicy`, `config.peakConcurrency` | 30 / 60 min sessions; limits in `.env.example`; no OTP |
| D10 | published terms versions, `config.retentionPolicy`, `config.uatApproval`, `config.approvalEvidence` | sample terms text; no retention job |

Points that need an explicit answer because the source does not settle them:
1. Proposed claim transitions and "cancel does not return stock or chance" (D08) are a proposal, not a confirmed SOP.
2. After the campaign ends, a customer with a committed result can still verify and view it; for how long is undefined (D10).
3. **Changed 14 Dec 2026 (V3 correction) — needs owner confirmation.** A result now counts as acknowledged as soon as it is displayed to its owner (before: only when "open next box" was pressed). Effect: a customer who comes back with a chance left starts at gift selection; a committed draw whose result never reached the screen is still shown first; a second draw always needs an explicit tap. The server rule and API are unchanged (the same idempotent acknowledge endpoint is called earlier). If the stricter "must press next" rule is wanted, it is a one-line client change. See `docs/14-final-design-workflow-report.md` §1 (D01).
4. The reference id format (`PREFIX-XXXX-XXXX-XXXX`) and prefix are configurable; the real prefix is not defined (D07/D08).

### Added 14 Dec 2026 (V3 design + workflow correction)

- **Terms scroll gate removed.** `docs/01-requirements.md` proposed "scroll to the end" before the consent checkbox unlocks. The V3 audit (D02) requires consent to be always reachable, so the checkbox is now always enabled (still never pre-checked; acceptance is still bound to the terms version server-side). Confirm, or ask for the gate back.
- **Opening animation length** is 1.7 s (`animationMs` in `config/theme.christmas.json`, was 1.4 s) to sit inside the audit's 1–2 s range. Design owner may change the value in the theme file.
- **Landing reward line** shows a summary of the configured rewards' display values. The reference's "คูปองรวมมูลค่ากว่า 300,000 บาท" stays out until a total value is approved.

## Added 17 Dec 2026 (V4 festive theme + seven-step journey) — need owner confirmation

- **Sealed reward.** A draw is committed when the box is chosen, but the customer sees the reward only after tapping
  the mystery coupon. If they leave before tapping, the reward exists (stock and chance are used, admin can see it)
  and the coupon is offered again on their next visit. Confirm this is acceptable for CS and reporting.
- **Opening length.** The mandatory animation is 4.0 s (`animationMs` in the theme manifest). Confirm the length.
- **Final art.** V4 raster art is re-graded from the V2 masters because no image generator was available.
  `IMAGE_GENERATION_REQUESTS_V4.md` lists the purpose-made files (houses in the background, 3D coupon). Decide
  whether to commission them before launch.
- **Green usage.** Green is used for the chances pill, the "open next box" button, green gift boxes and the desktop
  surround. Confirm against brand guidelines.
