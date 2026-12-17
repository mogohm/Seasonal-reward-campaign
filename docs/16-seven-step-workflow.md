# 16 — Seven-step customer workflow (V4)

Date: 17 Dec 2026. Replaces the six-screen flow. Server rules for eligibility, the weighted draw, stock and
idempotency are unchanged; V4 adds one presentation stage and one server-side flag.

## Screens and routes

| Step | Screen | Route | Journey state |
|---|---|---|---|
| 01 | Landing | `/c/<slug>` | `LANDING` |
| 02 | Terms and conditions | `/c/<slug>/terms` | `TERMS_REQUIRED` |
| 03 | Verify eligibility | `/c/<slug>/verify` | `VERIFY_REQUIRED` |
| 04 | Choose gift box | `/c/<slug>/gifts` | `GIFT_SELECTION`, `DRAW_PENDING` |
| 05 | Gift opening animation | `/c/<slug>/opening` | `GIFT_OPENING` |
| 06 | Mystery coupon reveal (new) | `/c/<slug>/coupon` | `COUPON_READY`, `COUPON_REVEALING` |
| 07 | Reward result (and history view) | `/c/<slug>/result` | `RESULT`, `HISTORY` |

URLs still carry only the campaign slug and the step. No reference or customer data is in a URL.

## State machine

The table lives in `src/components/campaign/journey.ts` (pure functions, unit tested in
`tests/unit/journey.test.ts`). Screens move with `advance(to)`, which refuses any transition not in the table.

Required sequence for a new draw:

`GIFT_SELECTION → DRAW_PENDING → GIFT_OPENING → COUPON_READY → COUPON_REVEALING → RESULT`

Refused by the table:

- `GIFT_OPENING → RESULT` (the opening has one exit: the sealed coupon),
- `COUPON_READY → RESULT` (needs the tap),
- `GIFT_SELECTION → GIFT_OPENING` (needs a confirmed draw),
- any move into `DRAW_PENDING` except from `GIFT_SELECTION`.

A draw request may be sent only in `GIFT_SELECTION`; a reveal request only in `COUPON_READY`.

The client table is a guard against timers and stray taps, not the authority. The server decides what was drawn
and whether it was revealed, and after a refresh the client asks the server where the customer belongs
(`resumeState`).

## What the server does

| Moment | Call | Effect |
|---|---|---|
| Gift tapped | `POST /draw` (intent + idempotency key, unchanged) | One transaction: RNG, stock −1, chance +1, draw row, audit. Answer: `{ draw: { reference, giftNo, chanceNo, createdAt, revealed }, remaining, replayed }`. No outcome, no reward. |
| Opening plays | none | The reward is already committed. |
| Coupon tapped | `POST /results/<reference>/reveal` (new) | Stamps `draw_intents.revealed_at` once and returns the committed result. No RNG, no stock, no chance. Idempotent, owner-only, rate limited, no request body. |
| Result on screen | `POST /results/<reference>/acknowledge` (unchanged) | Marks it delivered so the next visit starts at selection. Refused with `REVEAL_REQUIRED` (409) while the coupon is sealed. |

Before V4 the draw answer contained the reward, so it was in the browser during the animation. Now a sealed
draw is not readable at all: `GET /results` lists it only under `sealed` (handle without reward) and
`GET /results/<reference>` answers 404 until it is revealed.

`GET /me` has a new status `REVEAL_PENDING`. Order of precedence:

1. `REVEAL_PENDING`: a committed draw whose coupon was never tapped → screen 06.
2. `RESULT_PENDING`: revealed but never shown → screen 07.
3. `CAN_DRAW` → screen 04 (a new intent is issued only here).
4. `NO_CHANCES` / `CAMPAIGN_NOT_ACTIVE` with history → screen 07.

Database: migration `db/migrations/0003_coupon_reveal.sql` adds `draw_intents.revealed_at` and a check that a
draw cannot be acknowledged before it is revealed. It is additive. Existing draws that were already
acknowledged are marked revealed; a draw that was never shown becomes a sealed coupon. The `draws` table stays
immutable.

## Refresh and recovery

| Case | What happens |
|---|---|
| A. Refresh while the draw request is open | Gift selection asks `/me`. If the draw committed, the customer goes to its sealed coupon; if not, the same intent and key can be retried. Never a second draw. |
| B. Refresh during the opening | The same sealed draw is found again and the opening replays, then the coupon. |
| C. Refresh while the coupon waits | Same sealed coupon. Nothing is revealed. |
| D. Refresh during the reveal | If the server recorded the reveal, the result screen shows that result. If not, the sealed coupon is shown again. |
| E. Refresh after the reveal | Same result, same reference. |
| Lost answer to the draw | Error with "ตรวจสอบผลอีกครั้ง"; it leads to the sealed coupon of the committed draw. |
| Lost answer to the reveal | The coupon stays on screen with a message; tapping again repeats the same idempotent reveal. |
| Session expired | Back to the start; after verifying again the customer lands by the precedence above. |

Recovery state is in PostgreSQL. `sessionStorage` holds only the idempotency key of the current intent, as before.

## Demo

The isolated demo uses the same seven screens and the same components. Its in-memory gateway now seals a
simulated draw until the coupon is tapped (`reveal`), so the mandatory opening, the tap and the reveal animation
can be shown. Forced outcomes still exist only in the demo build; `scripts/verify-artifact.mjs` checks that.

## Decision for the business owner

Recorded in `docs/05-pending-decisions.md`: a customer who closes the page before tapping the coupon keeps a
committed reward that they have not seen. It is shown as "sealed" to them on return. Admin winner lists show
the draw from the moment it is committed. Confirm that this is the wanted behaviour for CS.
