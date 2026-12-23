# 19 — Secret Santa "A4 Champagne Terrace" (20 Dec 2026)

The owner supplied an asset pack (`Secret_Santa_A4_Champagne_Terrace_Asset_Pack`) with an approved mock-up.
This document records what was taken from it, how each screen uses it, and what was checked.
The pack's own notes, manifest, mock-up and contact sheet are kept in `reference/secret-santa-a4/`.

Nothing in the draw, reveal, session, admin or demo-isolation logic changed. This is a theme and layout change.

## What changed

| Area | Before (V4) | Now |
|---|---|---|
| Palette | red / emerald / gold on a dark red stage | cream terrace, cognac buttons, champagne gold lines, forest-green display type, dark brown text |
| Art | re-graded V2 art, vector coupons | the 26 supplied WebP files in `public/themes/christmas-v4/` |
| Backgrounds | one background for every screen | per screen: landing scene, selection scene, opening scene (also used by the coupon screen), plain terrace for terms, verify and result |
| Header | dark red bar with garland | no bar; logo and the "sample data" badge sit on the sky |
| Landing | HTML-layered trees and gifts, info card | scene already holds tree and gifts; HTML adds eyebrow, name, tagline, button, two fact lines, terms link |
| Verify | tree and gifts in the foreground | plain form on the terrace |
| Selection | tree image + gifts in a flex box | tree is in the scene; six gift buttons stand on the scene's floor with contact shadows, no floating |
| Opening | CSS light and rays | supplied `reveal-glow.webp` rising from the mouth of the box, behind the box body; same 4 s timeline |
| Mystery coupon | tilted floating coupon, gift icon and text, open box below | flat gold ticket with "?", gold bow on top, plus a button "เปิดดูรางวัล" that runs the same reveal |
| Result | tilted coupon with a bow | flat cream coupon frame, serif value |

## Files

- `config/theme.christmas.json` — new tokens; coupons now `.webp`; new optional keys `assets.scenes`
  (`landing`, `landingMobile`, `select`, `selectMobile`, `opening`, `openingMobile`), `assets.revealGlow`,
  `assets.snowContact`.
- `src/themes/registry.ts` — the optional keys above, validated against the same local-asset allow-list.
- `src/components/campaign/flow.tsx` — `Stage` takes `scene`; renders `.cs-scenery`.
- `src/components/campaign/screens-entry.tsx`, `screens-draw.tsx` — markup of landing, verify, selection, opening, coupon.
- `src/components/campaign/campaign.css` — rewritten for the light theme.
- `src/lib/types.ts`, `src/server/settings/config.ts`, `src/components/admin/settings.tsx` — optional `copy.eyebrow`.
- `config/campaign.mock.json`, `scripts/seed.ts`, `src/demo/mock-gateway.ts` — mock title "Secret Santa", eyebrow
  "Christmas Rewards", placeholder logo path.
- `tests/e2e/workflow-v4.spec.ts`, `tests/e2e/customer.spec.ts` — theme tokens, scene check, coupon heading.

`garland.webp`, `snow-floor.webp`, `tree.webp` and `snow-contact.webp` are in the folder as delivered but are not
drawn: the pack's notes say not to layer them over the integrated scenes.

## How the gifts line up with the scene

`.cs-scenery` and `.cs-floor` are the same box: full stage height, 9:16, anchored bottom-centre. The mobile scene is
a 9:16 crop of the 2:3 tablet/desktop scene, so both render at the same scale in that box. Gift positions are
percentages of the box, which keeps them on the same floor line at every stage size where the stage is not wider
than 9:16. On a stage wider than 9:16 the picture is fitted by width and the gifts can drift a few pixels.

Landing and selection have a minimum stage height (`min(200vw, 800px)`), so on short phones those two screens
scroll slightly instead of squeezing the headline into the tree.

## Local data

The local development database was updated in place for the mock campaign `christmas-mock` only: title, eyebrow
and placeholder logo path. No other row was touched. A fresh seed produces the same values.

## Checks run on 20 Dec 2026 (after the last code change)

| Check | Result |
|---|---|
| `npx eslint .` | exit 0 |
| `npm run typecheck` | exit 0 |
| `node scripts/vitest.mjs run` | 101 passed, 0 failed (run before the final CSS and admin-field edits; neither is covered by these tests) |
| `npx next build`, `npm run demo:build` | exit 0 (`docs/evidence/a4-build.log`, `a4-demo-build.log`) |
| `node scripts/verify-artifact.mjs` | passed (`docs/evidence/a4-artifact.log`) |
| `npx playwright test` | 67 passed, 0 failed, 123 skipped by design (`docs/evidence/a4-e2e.log`) |
| Text contrast at 390×844 | no element below WCAG AA; lowest measured 5.8 (`docs/evidence/v4-contrast-390x844.json`) |

An earlier Playwright run the same day had 47 passed and 20 failed. All 20 had one cause: the front row of gifts
covered the centre of the back row, so box 1 could not be tapped. The back row was raised and the run repeated.

Looked at by eye: all seven screens at 390×844 against the mock-up
(`artifacts/a4/visual-comparison/reference-vs-built-390x844.png`); landing and selection at 375×812, 430×932 and
768×1024 (`other-viewports.png`); landing, selection, coupon and result at 1440×900 (`desktop-1440x900.png`).
Screenshots of every screen and size are in `artifacts/v4/screenshots/`.

## Known differences from the mock-up

- Six gift boxes instead of three (the settings schema requires 5–7).
- A small logo row at the top; the mock-up has none.
- Two fact lines (period, reward summary) under the landing button; on a 390×844 screen the button covers the
  lowest edge of the gifts in the scene.
- Terms are the campaign's real text in a scrolling card, not five numbered lines.
- Result keeps the Reference row and copy buttons.
- Opening keeps the existing sequence (lid leaves, sealed coupon rises) instead of a lid hovering over the box.

## Not verified

Real devices; contrast at sizes other than 390×844 and on the opening screen; a stage wider than 9:16; the T40
load test. Open owner decisions are in `docs/05-pending-decisions.md` (section dated 20 Dec 2026).
