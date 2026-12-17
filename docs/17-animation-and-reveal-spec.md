# 17 — Opening animation and coupon reveal (V4)

Date: 17 Dec 2026. Durations come from the theme manifest: `animationMs` = 4000, `revealMs` = 1100.

## Screen 05 — gift opening (4.0 s, mandatory)

Starts only after the server confirmed a committed draw. One timer, started once per draw.

| Time | What is on screen | Keyframes (`campaign.css`) |
|---|---|---|
| 0.0–0.5 s | Selected box, closed. Gold glow builds, small squash-and-wiggle | `cs-closed`, `cs-glow` |
| 0.5–1.5 s | Camera-style zoom (0.84 → 1.0). Closed box swaps to body + lid; lid lifts and tilts | `cs-zoom`, `cs-lid` |
| 1.5–3.0 s | Light pours out, rays, six sparkles, ten rising particles. Lid leaves. The gold coupon rises out of the box | `cs-inner`, `cs-rays`, `cs-spark`, `cs-mote`, `cs-rise` |
| 3.0–4.0 s | Coupon settles above the box at full size. Then screen 06 | `cs-rise` (last quarter) |

Layers, back to front: glow, rays, box body, inner light, coupon, a second copy of the body clipped to the
outer walls (so the coupon comes out from inside), lid, closed box, sparkles and particles.

Cannot be skipped:

- There is no skip button and no click, touch or key handler on the screen.
- The only exit is the timer, and its only allowed transition is `GIFT_OPENING → COUPON_READY`.
- Repeated taps do not restart or speed up anything; no draw request can be sent in this state.
- Browser and OS navigation (back, close tab, screen reader) are not blocked. Leaving and returning leads to
  the same sealed coupon.

## Screen 06 — mystery coupon

Heading "คูปองรางวัลพร้อมแล้ว!", instruction "แตะคูปองเพื่อเปิดดูรางวัล".

- The coupon is a real `<button>` (`data-testid="mystery-coupon"`), accessible name
  "คูปองรางวัลที่ยังไม่เปิด แตะเพื่อเปิดดูรางวัล". Enter and Space work. Focus ring is visible.
- Idle: the coupon floats (3.2 s loop on an inner layer, so the tap target itself does not move), slow rays,
  three twinkles, light from the opened box below.
- It shows "คูปองรางวัล" only. Reward name, value, reference and customer data are not in the DOM, and the
  browser does not hold them: they arrive with the answer to the reveal call.
- No timer. The screen waits until the tap (or until the session ends).

Reveal after one tap (1.1 s):

| Time | Effect |
|---|---|
| 0–0.3 s | Anticipation: slight shrink and wobble |
| 0.3–0.8 s | Coupon flips to its ivory face |
| 0.55–1.1 s | Gold flash, 18 confetti pieces (red, green, gold, white) |
| at 1.1 s or when the server answers, whichever is later | Screen 07 |

A second tap during the reveal is ignored (ref guard + state guard), so one reveal request is sent.
If the request fails, the coupon returns to its idle state with a message and can be tapped again.

## Reduced motion

With `prefers-reduced-motion: reduce`:

- Screen 05 shows the opened box with the coupon above it as a still picture for 0.9 s (no movement).
- Screen 06 has no floating or rays; the reveal is a 0.3 s change without flip or confetti.
- The coupon tap is still required. Reduced motion never reveals the reward automatically.

## Checked by tests

`tests/e2e/workflow-v4.spec.ts`: frames at 0.25, 1.0, 1.5, 2.3, 3.0 and 3.9 s at five viewports; no control on
screen 05; three seconds of taps, keys and `history.forward()` do not leave it; at least 3.7 s pass before
screen 06; screen 06 is unchanged after 5 s; double tap sends one reveal. `tests/e2e/customer.spec.ts` covers the
keyboard-only, reduced-motion path.
