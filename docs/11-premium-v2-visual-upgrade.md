# Premium V2 visual upgrade — customer screens

Date: 2026-12-14. Scope: presentation layer of the six customer screens only. Source of truth:
`config/theme.christmas.json`, `prototype/index.html`, `reference/prototype-*.png`, `reference/00-six-screen-flow.png`
(PPTX mock-ups) and `docs/03-design-assets.md` ("Premium V2 acceptance").

## What changed

| File | Change |
|---|---|
| `src/components/campaign/campaign.css` | Rewritten to the V2 art direction: photographic backdrop, snow ground plane, gold gradient headline, glass/ivory cards, staggered gift layout, layered opening animation, CSS perforated ticket. Art sizes use container units so the composition scales from 320 px to the 460 px stage. |
| `src/components/campaign/screens-entry.tsx` | Landing hero light layer, pill link/disclosure, decorative gift on the verify screen, `data-screen` hooks. |
| `src/components/campaign/screens-draw.tsx` | Opening scene rebuilt with separate body, lid and closed-box layers plus glow, rays and inner light; confetti removed; ticket wrapper; gift art chosen by a shared helper. |
| `src/components/campaign/flow.tsx` | Passes the optional snow-floor asset to CSS. |
| `src/themes/registry.ts` | Manifest accepts optional `assets.snowFloor` and `artDirection`; `giftArtFor()` keeps the selection grid and the opening animation on the same art. |
| `config/theme.sample-newyear.json` | Sample theme now reuses the realistic WebP art (it previously pointed at the legacy SVG sprites). |
| `scripts/shots-flow.mjs` | Dev helper that captures every screen and frozen frames of the opening animation from the isolated demo. |

Not changed: database schema and migrations, API routes and contracts, reward allocation, session/terms/verification logic,
rate limits, admin back office logic, demo isolation. No test assertion was changed for this upgrade.

The legacy SVG tree and gift sprites are no longer referenced by any theme; they stay in `public/themes/christmas/` as the
archival fallback the design document asks for.

## Screen-by-screen comparison

Compared at 390×844 against the PPTX mock-up (hierarchy) and the V2 prototype (art direction). Screenshots:
`docs/screenshots/customer/0N-*-<viewport>-<engine>.png`.

| Screen | Matches | Deliberate differences |
|---|---|---|
| 01 Landing | Gold italic headline, tilted purple ribbon, realistic tree with three gifts on snow, ivory info card with period and coupon rows, primary CTA, terms link | Tree sits left of the centre gift so its star stays visible (the prototype hides most of it behind the gift at mobile width). Reward values come from campaign data, not from art; the PPTX "300,000 บาท" figure is not shown because it is not an approved value. A sample-data badge replaces the PPTX menu icon (no menu exists in the flow). |
| 02 Terms | Title, ivory card, version line, numbered text, unchecked acceptance, disabled CTA until accepted | Terms body scrolls inside the card and unlocks the checkbox at the end (existing behaviour, with a jump-to-end control). |
| 03 Verify | Two light cards with icon labels and inset inputs, CTA, privacy line, back link | A single realistic gift anchors the empty lower area, echoing the PPTX corner gift. It is a flex item, so it can never cover the error message or the back link. |
| 04 Select | Title, remaining-chances pill, large tree, six gifts in two staggered rows, labels on hover/focus, snow ground | Colours alternate by row through `giftArtFor()`; the count stays configurable (5–7). The glow follows hover/focus/selection instead of a fixed pointing hand. |
| 05 Opening | Closed box, then separate lid lifting up and tilting, body fixed, warm glow and rays, sparkles, caption, progress bar, skip link | Adds a short "settle" on the closed box before the lid lifts and a soft ground shadow. Runs for `animationMs` (1400 ms) and only after the server has committed the result; reduced motion skips it. |
| 06 Result | Two-line heading with gold second line, tilted perforated ticket with HTML name/value/conditions, data card with copy buttons, capture notice, CS button, home button | Reference ID and date are shown in the data card (required for claim verification; the PPTX card lists only Brand ID and phone). Gold laurels/streamers from the PPTX are rendered as soft CSS light, not illustration. |

## Rules checked

- No cartoon, emoji or flat-vector tree/gift art on any customer screen.
- No reference screenshot is used as a background; backgrounds are the supplied environment WebP files.
- All text, including reward name, value and conditions, is HTML.
- Gift buttons remain real buttons with `aria-label`, keyboard focus and a visible focus ring.
- `prefers-reduced-motion` disables the animations and the opening screen moves straight to the result.

## Verification run on the final code (2026-12-14)

| Check | Observed result |
|---|---|
| `npx eslint .` | exit 0 |
| `npm run typecheck` | exit 0 |
| `node scripts/vitest.mjs run` | 90 passed / 90 |
| `npx next build`, demo build | both exit 0 |
| `node scripts/verify-artifact.mjs` | passed |
| `npx playwright test` | 51 passed, 0 failed, 59 skipped by design |

The browser suite covers 1440×900, 390×844 and 360×740 on Chromium and 768×1024 and 390×844 on WebKit, including the
no-horizontal-overflow check on every customer screen.

## Not verified

- Real iOS/Android devices and Safari on a physical device (WebKit emulation only).
- Visual sign-off by the design owner; the comparison above is my own reading of the references.
- Colour contrast was not measured with a tool on the new gradients.
