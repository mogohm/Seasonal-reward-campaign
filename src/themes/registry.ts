// Theme registry: a season is a manifest (tokens + asset paths). Core flow/reward logic never changes per season.
// To add a season: drop assets under public/themes/<name>/, add config/theme.<name>.json, register it below.
import christmas from '@config/theme.christmas.json';
import sampleNewYear from '@config/theme.sample-newyear.json';

export type SceneKey = 'landing' | 'landingMobile' | 'select' | 'selectMobile' | 'opening' | 'openingMobile';
export interface GiftArt { color: string; closed: string; body: string; lid: string }
export interface ThemeManifest {
  key: string;
  status: string;
  tokens: { ink: string; deep: string; primary: string; accent: string; gold: string; ivory: string; lavender: string; /** Optional second brand colour pair (V4 festive green). */ green?: string; emerald?: string; font: string };
  assets: { background: string; mobileBackground: string; tree: string; logo: string; coupon: string; sparkle: string; ornament: string; gifts: GiftArt[]; /** Optional ground plane that anchors the tree and gifts into the scene. */ snowFloor?: string; /** Optional decorative laurel shown beside the result heading. */ laurel?: string; /** Optional strip hung under the header. */ garland?: string; /** Sealed coupon the customer taps (front) and the face it flips to (back). No reward text is ever baked in. */ mysteryCoupon?: string; couponBack?: string; /** Optional satin bow laid over the coupons. */ bow?: string; /** Optional light burst placed at the mouth of the opened box. */ revealGlow?: string; /** Optional thin snow edge. */ snowContact?: string; /** Optional full-stage scenes that already contain the tree (and, on landing, the gifts). A screen without a scene uses the plain background. */ scenes?: Partial<Record<SceneKey, string>> };
  /** Optional colour of the page around the stage and of the browser's own bars on phones (status bar, toolbar). Without it the site default is used. */
  pageColor?: string;
  giftCount: number;
  animationMs: number;
  /** Duration of the coupon reveal after the tap (ms). */
  revealMs?: number;
  /** Informational: the approved art direction of the manifest (e.g. premium-photorealistic-2.5D). */
  artDirection?: string;
}

/** Which gift art a box number shows. Shared by the selection grid and the opening animation so they always agree. */
export function giftArtFor(theme: ThemeManifest, giftNo: number): GiftArt {
  const n = theme.assets.gifts.length;
  const i = Math.max(0, giftNo - 1);
  // Shift each row of three by one so neighbouring rows do not repeat the same colour column.
  return theme.assets.gifts[(((i + Math.floor(i / 3)) % n) + n) % n]!;
}

/** Assets may only come from the local, versioned theme folder (no remote or user-supplied URLs). */
const ASSET_ALLOW = /^\/themes\/[a-z0-9-]+\/[A-Za-z0-9._-]+\.(svg|webp|png|jpg|jpeg|avif)$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;

export function isAllowedAsset(path: unknown): path is string {
  return typeof path === 'string' && ASSET_ALLOW.test(path) && !path.includes('..');
}

function validate(m: ThemeManifest): ThemeManifest {
  const a = m.assets;
  const paths = [a.background, a.mobileBackground, a.tree, a.logo, a.coupon, a.sparkle, a.ornament, ...(a.snowFloor ? [a.snowFloor] : []), ...(a.laurel ? [a.laurel] : []), ...(a.garland ? [a.garland] : []), ...(a.mysteryCoupon ? [a.mysteryCoupon] : []), ...(a.couponBack ? [a.couponBack] : []), ...(a.bow ? [a.bow] : []), ...(a.revealGlow ? [a.revealGlow] : []), ...(a.snowContact ? [a.snowContact] : []), ...Object.values(a.scenes ?? {}), ...a.gifts.flatMap((g) => [g.closed, g.body, g.lid])];
  for (const p of paths) if (!isAllowedAsset(p)) throw new Error(`theme ${m.key}: asset not allowed: ${String(p)}`);
  for (const [k, v] of Object.entries(m.tokens)) if (k !== 'font' && !COLOR.test(v as string)) throw new Error(`theme ${m.key}: bad colour token ${k}`);
  if (!a.gifts.length) throw new Error(`theme ${m.key}: no gift art`);
  if (m.giftCount < 5 || m.giftCount > 7) throw new Error(`theme ${m.key}: giftCount must be 5–7`);
  return m;
}

const THEMES: Record<string, ThemeManifest> = Object.fromEntries(
  [christmas as ThemeManifest, sampleNewYear as ThemeManifest].map((m) => [m.key, validate(m)]),
);

export const themeKeys = (): string[] => Object.keys(THEMES);
export const hasTheme = (key: string): boolean => Object.prototype.hasOwnProperty.call(THEMES, key);
export function getTheme(key: string): ThemeManifest {
  const t = THEMES[key];
  if (!t) throw new Error(`unknown theme: ${key}`);
  return t;
}
