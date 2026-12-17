# 15 — Christmas Festive V4 design (red, green, gold)

Date: 17 Dec 2026. Status: implemented locally, waiting for visual approval. Not deployed.

V4 replaces the purple Premium V2/V3 look of the customer site with a bright red, emerald and gold Christmas theme
and upgrades the art to match. The admin back office is unchanged. Screens and behaviour are in
`docs/16-seven-step-workflow.md`; the animation is in `docs/17-animation-and-reveal-spec.md`.

## Colour tokens

Set in `config/theme.christmas.json`, passed to CSS as variables on `.cs-root`.

| Token | Value | Used for |
|---|---|---|
| `primary` (Christmas Red) | `#D71932` | Stage background, primary buttons, reward value |
| `deep` (Ruby Red) | `#A50E24` | Header, ribbon, button shadow side, text on ivory |
| `ink` | `#4A0612` | Legibility veils, pills, error panels (derived dark ruby) |
| `green` (Festive Green) | `#008D49` | "Chances left" pill, "open next box" button, confetti, desktop surround |
| `emerald` (Emerald Green) | `#075432` | Dark side of green gradients, desktop surround |
| `gold` (Metallic Gold) | `#FFD36A` | Borders, headings, coupon, light |
| `ivory` (Snow Ivory) | `#FFF9ED` | Cards, secondary buttons, reward coupon |
| `accent` | `#FF4D5E` | Glow only (never behind text) |

`green` and `emerald` are new optional tokens in the theme manifest; a theme without them falls back to
`primary`/`deep`, so the sample New Year theme still loads.

## Where each colour shows up

- Mobile: red scene with white snow, gold headings, ivory cards. Green appears on the chances pill, the green gift
  boxes, the pine garland and tree, the "เปิดกล่องถัดไป" button and the confetti.
- Tablet and desktop: the red stage sits on an emerald surround with warm bokeh and a gold frame.
- No purple token, image or shadow is left in the customer stylesheet. The E2E test checks the live tokens and
  that no image from the purple set is requested.

## Assets

All V4 art is in `public/themes/christmas-v4/`. The old folder `public/themes/christmas/` is kept because the sample
New Year theme and the brand placeholder still point to it.

| File | What it is | How it was made |
|---|---|---|
| `gift-red-{closed,body,lid}.webp` | Red velvet box, gold satin ribbon | Re-graded from the photoreal V2 master |
| `gift-green-{closed,body,lid}.webp` | Emerald velvet box, gold satin ribbon | Re-graded from the V2 master |
| `gift-ivory-{closed,body,lid}.webp` | Ivory box, red satin ribbon | Re-graded from the V2 master |
| `tree.webp` | Decorated tree: red baubles and bows, gold lights | Re-graded from the V2 master |
| `festive-background.webp`, `festive-background-mobile.webp` | Red sky, white snow, pines | Re-graded from the V2 scenes |
| `snow-floor.webp` | White snow foreground | Re-graded from the V2 floor |
| `bow-red.webp`, `bow-gold.webp` | Satin bows with transparency | Cut out of the lid master by material colour |
| `garland.webp` | Pine garland with bows and lights (header strip) | Composited from the tree |
| `mystery-coupon.svg` | Gold sealed coupon (front) | Drawn for V4 |
| `coupon-back.svg` | Ivory face the coupon flips to | Drawn for V4 |
| `coupon-frame.svg` | Ivory and gold reward coupon frame | Drawn for V4 |
| `ornament.svg`, `sparkle.svg`, `laurel.svg`, `brand-placeholder.svg` | Small decorations, placeholder logo | Drawn / reused (they carry no purple) |

Light rays, glow, floating particles and confetti are CSS, so they stay sharp and cost no download.
Body and lid of each box keep the exact canvas of the V2 masters, so they stay aligned in the opening animation.

### How the raster art was produced, and its limit

No image-generation tool was available in this session. `scripts/build-festive-v4-assets.mjs` (run by hand,
never at request time) rebuilds the raster files from the photoreal V2 masters. It is not a global hue shift:
each material (velvet, satin, baubles, sky, snow) is separated per pixel and mapped through its own
shadow-to-highlight colour ramp, and the results are written as new files.

That gives real red, green and ivory boxes with correct shading, but it cannot add things the masters do not
contain. Compared with the stakeholder reference, these are still missing:

- houses with lit windows and string lights in the background,
- a 3D-rendered coupon with real thickness (the coupon is flat vector art with gradients),
- more varied gift shapes and ornaments.

Exact prompts, sizes and file names for those are in `IMAGE_GENERATION_REQUESTS_V4.md`. Dropping the generated
files into `public/themes/christmas-v4/` under the same names needs no code change.

## Rules that did not change

- Every text, value, customer detail and button is real HTML. No screenshot is used as UI.
- No device frame. No remote assets: the theme registry only accepts files under `/themes/<name>/`.
- `prefers-reduced-motion` is respected (see doc 17).
- Text contrast is measured on rendered pixels at 390x844 by the E2E suite; results are in
  `docs/evidence/v4-contrast-390x844.json`.
