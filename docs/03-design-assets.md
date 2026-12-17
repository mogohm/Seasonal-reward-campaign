# Visual system — Christmas / Purple Festive
Source pp.3–8: six mobile mockups, realistic 2.5D purple, champagne gold, ivory, Kanit text. Real CI and logo pending. The packaged original reference images are NOT page backgrounds. V2 supersedes the flat SVG tree and gift art with AI-generated realistic 2.5D transparent WebP assets. The generated atlas is cropped into independent transparent layers; ivory/gold are color-adjusted variants. Use config/theme.christmas.json as authoritative.

## Design tokens (proposed)
Ink #210D39; Deep #301450; Primary #7431A0; Accent #AC58D2; Gold #F5D38F; Ivory #FFF6E8; Lavender #F3EAF9; text on light #261337; text on dark #FFF6FF. Kanit, Thai fallback system sans; optional self-hosted Kanit after license verification. H1 32–40 mobile, H2 24–28, body 16, caption >=14; line-height 1.45 Thai. Cards 18–22px radius, thin ivory border, purple shadow; buttons 48–56px high, gradient #A951C8→#632084, focus outline gold. No status bar or fake phone bezel. Customer max-width 460px; tablet/desktop centered stage; 16–24px padding; safe-area insets; scroll if content doesn't fit. Never truncate required terms/claim info. At 390×844 aim to fit primary result details, allow scroll on smaller screens. Keyboard, visible focus, contrast checks, 44px touch target, live status, reduced-motion.

## Screen art composition
Landing: winter background full-stage, HTML headline Christmas Rewards + Thai subhead, tree/gift cluster below, translucent ivory info card and CTA. Terms: same background subdued, white/lavender card, version + explicit unchecked acceptance. Verify: same stage with two glass/light inputs and clear labels. Select: large tree at center, six real buttons in 2×3 or art-directed arrangement (responsive); alternate gift colors but equal odds; aria-label Gift 1..6. Opening: separate cropped body and lid images positioned with CSS (see prototype); lid transforms upward/rotate, body stays fixed; glow behind using CSS radial gradient + sparkle; animation ~1.4s after committed result, skip if reduced motion. Result: CSS perforated ticket with HTML coupon name/value/conditions, separate data card + copy reference, capture warning and CS CTA. No reward text in art.

## Asset manifest
| File under public/themes/christmas | Usage |
|---|---|
| winter-background.webp | AI-generated 1024×1536 winter environment; use desktop / high density |
| winter-background-mobile.webp | 720×1080 optimized mobile backdrop |
| tree-realistic.webp | realistic transparent evergreen with warm lights and purple/gold ornaments |
| gift-{purple,ivory,gold}-closed-realistic.webp | complete realistic gift, button/hero |
| gift-{purple,ivory,gold}-body-realistic.webp | cropped base layer |
| gift-{purple,ivory,gold}-lid-realistic.webp | cropped animated lid |
| coupon-frame.svg | transparent 360×190 blank coupon, HTML overlay |
| ornament.svg | optional decoration |
| sparkle.svg | optional glow particles |
| brand-placeholder.svg | mock OurBrand only, replace with approved logo |

Preload mobile background + tree/hero only when needed; cache immutable versioned assets; lazy load admin thumbs; no large videos. Theme manifest config defines paths and tokens; production theme renderer should accept assets only from approved local/CDN allowlist. CSS animation transform/opacity; not canvas full 3D. Add reduced-motion CSS and skip opening button where appropriate. Asset visual QA on actual target viewport and Safari. New Year's theme can replace manifest assets, not core routes or reward engine.

## Optional future AI-art prompts (not required for prototype)
Generate separate transparent PNG/WebP images, no letters/numbers/logo: photorealistic 2.5D evergreen Christmas tree with warm champagne fairy lights, royal purple ornaments, snow, front view; isolated purple satin gift box base with gold ribbon, 3/4 view; matching lid at identical camera angle and scale, separate transparency; ivory and gold variants; blank ivory/lavender perforated ticket with no writing. Require matched geometry, no shadows clipped, no background. Export layers at 1024px and optimize; replace manifest only after visual alignment and approval.

## Admin UI blueprint (proposed, no prototype implementation)
Desktop-first with responsive sidebar: Overview, Customers & Import, Rewards, Winners & Claims, Settings, Users & Audit. Use light neutral content surface #F7F5FA, deep purple sidebar, high-contrast readable tables, campaign selector + environment badge in top bar, status labels in text not color alone. Dashboard KPI cards then participation trend, stock table and recent audited actions. Import wizard: select campaign → upload → map → preview tab Valid/Invalid/Conflict → review and confirm → batch result. Rewards: table with Tier, Value, Weight, Effective %, Total, Remaining, Lock, Active, Visible; editing drawer previews probability and records reason; confirm mutations. Claims: reference search, masked list, verified detail with full info only when allowed, timeline and claim action confirmation. Settings: tabs General, Theme, Terms & Privacy, Eligibility & Draw, CS, Readiness. Publish button disabled until server validation and approved evidence. Audit: filter by actor/action/time, show redacted delta and version; exports gated. Separate internal demo uses customer components, reward selector and persistent DEMO watermark. No unnecessary animation in admin.

## Premium V2 acceptance
Match original reference hierarchy, cinematic gold lighting, realistic velvet and satin material, winter scene, layered opening. Use the V2 reference screenshots and prototype. No cartoons or flat vector tree/gifts. Do not embed reference screenshots, invented logos, reward text or values in backgrounds. Legacy SVG assets remain for archival fallback only.

The new snow-floor.webp is a crop of the winter environment to anchor the objects with a blended ground plane. Match the final CSS compositing and staggered gift layout; the tile labels are visible on hover/focus, all gift buttons remain keyboard-accessible.

## V4 update (17 Dec 2026) — Christmas Festive red, green and gold

The purple Premium V2 set is no longer used by the Christmas theme. Current tokens, the asset list in
`public/themes/christmas-v4/`, how the files were produced and what is still missing compared with the
stakeholder reference are in `docs/15-festive-v4-design.md`. Requests for purpose-made art are in
`IMAGE_GENERATION_REQUESTS_V4.md`. The customer journey now has seven screens (`docs/16-seven-step-workflow.md`):
a mystery coupon screen sits between the opening animation and the result. Reference image:
`reference/v4-festive-seven-screen-reference.png` (the stakeholder image supplied on 17 Dec 2026).
