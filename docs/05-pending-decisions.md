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

## Added 20 Dec 2026 (Secret Santa "A4 Champagne Terrace" asset pack) — need owner confirmation

- **Number of gift boxes.** The approved A4 mock-up shows three boxes on the selection screen. The theme manifest
  and the settings schema require 5–7 (currently 6), so six boxes stand on the terrace in two rows. Confirm 6, or
  approve lowering the minimum to 3.
- **Campaign name.** The mock campaign is now titled "Secret Santa" with the small line "Christmas Rewards"
  (`copy.eyebrow`, editable in Admin → Settings). Both are mock values until the real name is approved.
- **Landing facts.** The mock-up has only the button and the terms link under the gifts. The period and the reward
  summary are kept as two small lines under the button. Confirm keeping them or moving them to the terms screen.
- **Second way to reveal.** The mock-up has a button under the mystery coupon. It runs the same idempotent reveal
  as tapping the coupon. Confirm that a button is acceptable next to the "tap the coupon" interaction.
- **Opening sequence.** The mock-up shows the lid hovering over the box. The existing 4 s sequence is kept (lid
  lifts away, sealed coupon rises), now with the supplied light burst. Confirm.
- **Brand logo.** The header has no bar any more, so a logo must be legible on a light sky. Supply a dark logo.
- **Superseded.** The red/green/gold V4 palette, `IMAGE_GENERATION_REQUESTS_V4.md` and the earlier "green usage"
  question no longer apply to this theme.

## Added 20 Dec 2026 (marketing brief "N8TH Secret Santa") — need owner confirmation

Implemented as the MOCK campaign `n8th-secret-santa` (docs/20-n8th-secret-santa-brief.md). Production activation
stays blocked by `mock: true` until these are approved.

- **Conflict with the handover rule "No nickname".** The brief verifies by phone + N8 Nickname (case-sensitive).
  Implemented as a per-campaign setting (`verifyBy: NICKNAME`); the default for every other campaign is still
  Brand ID + phone. Confirm that the nickname is the approved second factor (it is low assurance, see D09).
- **Headline "กว่า 1,000,000฿".** The same brief sets the prize budget at 250,000 baht and says the total is not
  told to customers. Confirm what the 1,000,000 figure refers to before it is shown publicly; it is a separate
  copy field (`copy.headline`) and can be removed without touching anything else.
- **Collection sheet (brief p.6).** The Google Sheet is readable by anyone with the link. Writing member phone
  numbers into it automatically needs (a) a decision that this is acceptable, (b) restricted sharing, (c) a
  service account. Until then: Admin export in the sheet's five columns.
- **Error messages.** "Mismatch" and "not found" are shown as one combined message so the form cannot be used to
  look up members. Confirm.
- **"Already took part".** The message is shown together with the earlier result. Confirm, or decide that the
  result must not be shown again.
- **Release days and "spread every day".** Proposed reading: release day = first day the prize can be drawn, it
  stays available afterwards; 10,000 and 5,000 tiers at most one per day; daily caps 2 / 3 / 15 / 50 for the
  1,000 / 500 / 200 / 100 tiers. Confirm or give the intended numbers.
- **Guaranteed prizes.** With per-draw rates a top prize may never be given (see docs/20). Decide whether that is
  acceptable or a guaranteed-release rule is wanted.
- **All prizes gone.** The draw then stops and the member keeps the chance (handover rule "no eligible pool = no
  deduction"). Decide whether such members should instead get "no prize".
- **Step order and button label.** Terms → verify → gifts is kept; the briefed terms button "ไปหน้าสุ่มของขวัญ"
  leads to verification. Confirm the label or the order.
- **"กล่องของขวัญแดงเขียว"** in the brief versus the approved A4 cream / cognac art. A4 art kept. Confirm.
- **Missing from the brief:** privacy notice, retention, brand logo, the member-list file layout (assumed
  columns: Brand ID, Phone no., Nick name N8), what happens when a member's nickname changes (currently sent to
  conflict review, never overwritten).
- **Internal demo (port 3200)** still shows the generic mock campaign, not the N8 wording.

## Added 22 Dec 2026 (marketing review of the N8TH Secret Santa build) — answers and what is still open

Full list: docs/21-marketing-review-22dec.md. Answered by marketing and implemented (still MOCK): dates 24 Dec –
1 Jan; nickname + phone confirmed; cream A4 art confirmed; terms → verify → gifts order confirmed; daily limits
agreed; contact link https://lin.ee/rvBRB9Q; headline budget 250K; one combined "not found" message with contact
and conditions buttons; earlier result shown again with "already took part".

- **Changed handover rule.** "No eligible pool = no deduction" no longer applies to `TO_NO_REWARD` campaigns:
  when a prize is configured but none can go out, the draw gives "no prize" and uses the chance (marketing: prizes
  must last to the last day; refusal lines supplied). Owner sign-off wanted because it overrides a hard constraint.
- **Public sheet with phone numbers.** Marketing: no need to restrict. Needs confirmation from the owner of
  customer-data policy. Nothing is sent until `SHEET_WEBHOOK_URL` / `SHEET_WEBHOOK_SECRET` are set.
- **250,000฿ on the first screen** versus "the total is not told to customers" in the brief table. Confirm.
- **Condition 01 dates**, **privacy sentence**, **music track**, **darker logo**, **guaranteed big prize**: see
  docs/21 "Still open".

## Added 23 Dec 2026

- **Member list for N8TH Secret Santa.** The data supplied is deposit logs with phone numbers but no N8 Nickname
  (and an ID only for November). Needed: either a member list with ID + phone + N8 Nickname, or a decision to verify
  by phone alone (weaker: anyone who knows a member's number could use that member's chance). Owner: marketing / data.
- **"รวมมูลค่า 1,000,000฿" on the first screen** while the prize table totals 250,000฿. Owner: campaign approver.
- **Landing title "SECRET SANTA"** (N8TH removed) is an interpretation of a red cross on the review slide.

## Added 23 Dec 2026 (member data, phone only)

- **Conflict with the handover and with the 20 Dec brief:** the project owner decided to load phone numbers only from
  the supplied deposit exports, so `n8th-secret-santa` verifies by the registered mobile alone (`verifyBy: PHONE`).
  This overrides "Brand ID + phone on the same record" and "phone + N8 Nickname" for this campaign only. Risk and
  mitigations: docs/22-phone-only-members.md. Needs sign-off by the campaign approver before production activation.
- Open: which deposits count as "through Line official"; what to do with the 349 non-mobile usernames; how a later
  nickname / ID list would be merged.

## 24 Dec 2026 — owner requests after go-live (N8TH Secret Santa)

- **Audit list shows who an entry is about.** The owner asked to see the phone and name next to each entry. The trail itself still stores no phone number or ID; the member is looked up when the list is read. Full phone / ID / nickname only for a role with `customers.pii`; other roles see the masked form and no nickname. This narrows "personal data in the audit list is hidden" to "not stored, and hidden from roles without `customers.pii`".
- **Winners export (full layout) has a Nickname column** after the phone.
- **Rewards page:** "chance by weight %" column and a "wanted chance (%)" field that computes the integer weight; the server still stores weights only.
- **Set-up sync** writes no settings version when nothing changed.
- **Hosting and limits (owner request, traffic above the approved peak).** Functions run in Singapore next to the database (`vercel.json`). The sheet sender runs one at a time per server instance. The owner approved raising the per-IP verification limit on the live site from 30 to 200 per 10 minutes (`VERIFY_RATE_IP_MAX=200` in the hosting settings; the default in code and `.env.example` stays 30) because members on one mobile carrier share addresses; the per-phone limit (8) and per-session limit (10) are unchanged.
- **Back office colours** follow the campaign theme; the overview page was redesigned (same figures).
