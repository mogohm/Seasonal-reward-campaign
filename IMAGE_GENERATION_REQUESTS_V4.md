# Image generation requests — Christmas Festive V4

> Superseded on 20 Dec 2026: the "Secret Santa A4 Champagne Terrace" asset pack supplied every file listed here
> (see `docs/19-secret-santa-a4.md`). Kept for the sizes and file names only.

No image-generation tool was available when V4 was built. The site currently uses art re-graded from the
photoreal V2 masters plus vector coupons (see `docs/15-festive-v4-design.md`). The requests below are for
purpose-made replacements. Save each file under `public/themes/christmas-v4/` with the given name; the layout
needs no code change when sizes and framing are kept.

Common style for every prompt: "premium international Christmas campaign, photorealistic 3D render, product
photography lighting, bright Christmas red #D71932 and emerald green #008D49 with metallic gold #FFD36A accents,
warm golden lights, clean bright snow, high saturation, no text, no logos, no watermark".

| # | File | Size (px) | Background | Prompt | Placement |
|---|---|---|---|---|---|
| 1 | `festive-background-mobile.webp` | 1080×1920 | Opaque | Portrait winter village at dusk seen through a soft red glow: snow-covered houses with warm lit windows left and right, string lights, pine trees, bright white snow field in the lower third, empty calm red sky in the upper two thirds for text, shallow depth of field, golden bokeh | Stage background on phones. Keep the upper 60% low-detail |
| 2 | `festive-background.webp` | 1600×2400 | Opaque | Same scene as #1, wider framing | Stage background on tablet/desktop |
| 3 | `tree.webp` | 1234×1320 | Transparent | Single decorated Christmas tree, full height, gold star on top, red and gold baubles, red satin bows, warm fairy lights, light snow on branches, front view, isolated | Landing (two trees), verify, gift selection. Trunk base at the bottom edge |
| 4 | `gift-red-closed.webp` | 1106×1164 | Transparent | Red velvet gift box with lid, wide gold satin ribbon and large bow, three-quarter view from slightly above, isolated, soft contact shadow removed | Selection, landing |
| 5 | `gift-red-body.webp` | 1136×928 | Transparent | The same red box without its lid, open top showing a gold satin interior, same camera angle as #4 | Opening animation. Must align with #6 |
| 6 | `gift-red-lid.webp` | 1236×888 | Transparent | The lid of the same red box with the gold bow, same camera angle, isolated | Opening animation |
| 7–9 | `gift-green-{closed,body,lid}.webp` | as #4–6 | Transparent | As #4–6 with emerald green velvet and gold ribbon | Same |
| 10–12 | `gift-ivory-{closed,body,lid}.webp` | as #4–6 | Transparent | As #4–6 with ivory matte box and red satin ribbon | Same |
| 13 | `mystery-coupon.webp` | 1280×800 | Transparent | Thick golden gift voucher ticket with notched sides, embossed border, fine sparkle texture, brushed metallic gold, slight perspective, completely blank centre (no text, no numbers) | Screen 05 and 06. Text is HTML on top. Then set `assets.mysteryCoupon` to this file |
| 14 | `coupon-back.webp` | 1280×800 | Transparent | The same ticket seen from the other side: ivory face with a soft gold sunburst, blank | Flip target on screen 06 |
| 15 | `coupon-frame.webp` | 1280×680 | Transparent | Ivory paper reward coupon with a gold foil border and notched sides, blank centre, flat front view | Screen 07 behind the HTML reward text. Then set `assets.coupon` |
| 16 | `garland.webp` | 2400×256 | Transparent | Seamless horizontal pine garland with red bows, gold baubles and warm lights, hanging in four scallops, tileable left to right | Strip under the header |
| 17 | `snow-floor.webp` | 1600×650 | Opaque | Close view of bright white snow drifts with a few golden sparkles, soft, no objects | Foreground of landing, verify and selection |
| 18 | `bow-red.webp` | 1024×666 | Transparent | Red satin bow, front view, isolated | On the coupons |

Rules for all files: no text or numbers inside the image, no UI, no phone frame; transparent files with clean
edges; keep the body and lid of a box on the same camera angle and scale; export WebP (quality about 90) or AVIF
for the two backgrounds.
