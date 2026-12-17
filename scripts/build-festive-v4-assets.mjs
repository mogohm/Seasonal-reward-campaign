// Offline asset pipeline for the "Christmas Festive V4" theme (red / emerald / gold).
// Run manually:  node scripts/build-festive-v4-assets.mjs
// It re-grades the photoreal V2 masters in public/themes/christmas/ per pixel and per material
// (velvet, satin ribbon, baubles, sky, snow) through hand-tuned colour ramps and writes NEW files to
// public/themes/christmas-v4/. Nothing here runs at request time and nothing is fetched from the network.
// This is a material re-grade, not a global hue-rotate: each material gets its own shadow→base→highlight ramp.
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const SRC = 'public/themes/christmas';
const OUT = 'public/themes/christmas-v4';
fs.mkdirSync(OUT, { recursive: true });

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Piecewise-linear colour ramp: stops = [[t, '#rrggbb'], ...] sorted by t. */
function ramp(stops) {
  const s = stops.map(([t, c]) => [t, hex(c)]);
  return (t) => {
    if (t <= s[0][0]) return s[0][1];
    for (let i = 1; i < s.length; i++) {
      if (t <= s[i][0]) { const [t0, c0] = s[i - 1], [t1, c1] = s[i]; const k = (t - t0) / (t1 - t0); return [0, 1, 2].map((j) => c0[j] + (c1[j] - c0[j]) * k); }
    }
    return s[s.length - 1][1];
  };
}

const RED_VELVET = ramp([[0, '#4A0510'], [0.16, '#8E0C1F'], [0.34, '#D71932'], [0.5, '#F0364A'], [0.75, '#FF7C86'], [1, '#FFD0D2']]);
const GREEN_VELVET = ramp([[0, '#02301B'], [0.16, '#075432'], [0.34, '#008D49'], [0.5, '#12A85E'], [0.75, '#5FD79A'], [1, '#CFF6E0']]);
const IVORY_VELVET = ramp([[0, '#B9A27C'], [0.16, '#E2D2B2'], [0.34, '#FFF4DE'], [0.5, '#FFF9ED'], [1, '#FFFFFF']]);
const GOLD_SATIN = ramp([[0, '#5A3708'], [0.3, '#9C6A14'], [0.52, '#D89C28'], [0.7, '#F6C54E'], [0.84, '#FFD36A'], [0.94, '#FFE9A8'], [1, '#FFF8DF']]);
const RED_SATIN = ramp([[0, '#3F040D'], [0.3, '#7F0A1B'], [0.52, '#B81129'], [0.7, '#D71932'], [0.84, '#EE3349'], [0.94, '#FF7480'], [1, '#FFC4C8']]);
const RED_BAUBLE = ramp([[0, '#3A040C'], [0.25, '#8E0C1F'], [0.5, '#D71932'], [0.72, '#F5475A'], [0.9, '#FF9CA2'], [1, '#FFE4E4']]);
const SKY = ramp([[0, '#3A040D'], [0.14, '#6E0818'], [0.3, '#A50E24'], [0.46, '#D71932'], [0.6, '#E9505A'], [0.74, '#F6B9B0'], [0.88, '#FFF1E6'], [1, '#FFFFFF']]);
const SNOW = ramp([[0, '#7A1420'], [0.35, '#D9797A'], [0.6, '#F7D9CF'], [0.8, '#FFF6EC'], [1, '#FFFFFF']]);

const max3 = (r, g, b) => Math.max(r, g, b);
/** 0..1: how strongly a pixel belongs to the old purple material. Warm (gold/ivory) and green pixels give 0. */
const purpleness = (r, g, b) => clamp((Math.min(r, b) - g) / (max3(r, g, b) * 0.22 + 1));

async function regrade(src, dst, fn, opts = {}) {
  const img = sharp(path.join(SRC, src)).ensureAlpha();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const out = fn(data[i], data[i + 1], data[i + 2]);
    data[i] = clamp(Math.round(out[0]), 0, 255); data[i + 1] = clamp(Math.round(out[1]), 0, 255); data[i + 2] = clamp(Math.round(out[2]), 0, 255);
  }
  let o = sharp(data, { raw: info });
  if (opts.opaque) o = o.removeAlpha();
  await o.webp({ quality: opts.quality ?? 90, alphaQuality: 100, effort: 6 }).toFile(path.join(OUT, dst));
  console.log('wrote', dst, `${info.width}x${info.height}`);
}

const mix = (a, b, k) => [0, 1, 2].map((j) => a[j] + (b[j] - a[j]) * k);

/** Gift boxes: the purple velvet takes `velvet`; everything else (champagne satin, gold lining) takes `satin`. */
function giftGrade(velvet, satin, velvetGain) {
  return (r, g, b) => {
    const v = max3(r, g, b) / 255;
    const p = purpleness(r, g, b);
    const vel = velvet(clamp(v * velvetGain));
    const sat = satin(clamp((v - 0.12) / 0.86));
    return mix(sat, vel, p);
  };
}

const GIFTS = [
  ['red', giftGrade(RED_VELVET, GOLD_SATIN, 1.0)],
  ['green', giftGrade(GREEN_VELVET, GOLD_SATIN, 1.0)],
  ['ivory', giftGrade(IVORY_VELVET, RED_SATIN, 1.0)],
];
for (const [name, fn] of GIFTS) {
  for (const part of ['closed', 'body', 'lid']) await regrade(`gift-purple-${part}-realistic.webp`, `gift-${name}-${part}.webp`, fn);
}

// Tree: purple baubles and bows become ruby red, needles get a richer emerald, lights stay warm gold.
await regrade('tree-realistic.webp', 'tree.webp', (r, g, b) => {
  const v = max3(r, g, b) / 255;
  const p = purpleness(r, g, b);
  let base = [r, g, b];
  if (g > r && g > b) { // needles: lift and saturate toward emerald
    const k = 1.22; const m = (r + g + b) / 3;
    base = [m + (r - m) * 1.1 * 0.92, (m + (g - m) * 1.45) * k, m + (b - m) * 1.2];
  } else if (r >= g && g >= b) { // gold / warm light: slightly richer
    const m = (r + g + b) / 3; base = [(m + (r - m) * 1.15) * 1.05, (m + (g - m) * 1.12) * 1.04, m + (b - m) * 1.15];
  }
  return mix(base, RED_BAUBLE(v), p);
});

// Scenes: violet night sky → ruby sky; lavender snow → warm white snow; gold bokeh and pines keep their own colour.
const sceneGrade = (r, g, b) => {
  const mx = max3(r, g, b), v = mx / 255;
  const cool = clamp((b - g) / (mx * 0.1 + 1)); // violet sky and lavender snow are both blue-over-green
  const sat = mx ? (mx - Math.min(r, g, b)) / mx : 0;
  const snowy = smooth(0.62, 0.86, v) * (1 - smooth(0.3, 0.55, sat));
  const target = mix(SKY(v), SNOW(v), snowy);
  let base = [r, g, b];
  if (r >= g && g >= b) base = [Math.min(255, r * 1.08), Math.min(255, g * 1.05), b]; // warm lights a touch brighter
  return mix(base, target, Math.max(cool, snowy * 0.85));
};
await regrade('winter-background-mobile.webp', 'festive-background-mobile.webp', sceneGrade, { opaque: true, quality: 86 });
await regrade('winter-background.webp', 'festive-background.webp', sceneGrade, { opaque: true, quality: 86 });
await regrade('snow-floor.webp', 'snow-floor.webp', (r, g, b) => {
  const mx = max3(r, g, b), v = mx / 255;
  const cool = clamp((b - g) / (mx * 0.06 + 1));
  const base = r >= g && g >= b ? [r, g, b] : [r, g, b];
  return mix(base, SNOW(clamp(v * 1.06)), cool);
}, { opaque: true, quality: 88 });

// Satin bows cut out of the lid master (velvet removed by its colour), used on the mystery coupon and the reward coupon.
async function bow(dst, satin) {
  const { data, info } = await sharp(path.join(SRC, 'gift-purple-lid-realistic.webp')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const cx = w * 0.5, cy = h * 0.36; // knot of the bow
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const v = max3(r, g, b) / 255, p = purpleness(r, g, b);
    const c = satin(clamp((v - 0.12) / 0.86));
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2];
    // keep the bow only: fade out the ribbon bands that run across the lid below and beside it
    const dx = (x - cx) / (w * 0.47), dy = (y - cy) / (h * 0.42);
    const keep = 1 - smooth(0.82, 1.0, Math.hypot(dx, dy));
    data[i + 3] = Math.round(data[i + 3] * (1 - smooth(0.25, 0.6, p)) * keep);
  }
  await sharp(data, { raw: info }).trim().webp({ quality: 92, alphaQuality: 100, effort: 6 }).toFile(path.join(OUT, dst));
  console.log('wrote', dst);
}
await bow('bow-red.webp', RED_SATIN);
await bow('bow-gold.webp', GOLD_SATIN);

// Garland strip for the header: built from the decorated middle band of the tree, mirrored into a repeatable swag.
{
  const tree = sharp(path.join(OUT, 'tree.webp'));
  const m = await tree.metadata();
  const cw = Math.round(m.width * 0.5), ch = Math.round(m.height * 0.2);
  const band = await tree.clone().extract({ left: Math.round(m.width * 0.25), top: Math.round(m.height * 0.6), width: cw, height: ch }).png().toBuffer();
  const flop = await sharp(band).flop().png().toBuffer();
  const W = cw * 4, H = ch;
  const strip = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([0, 1, 2, 3].map((k) => ({ input: k % 2 ? flop : band, left: k * cw, top: 0 }))).raw().toBuffer({ resolveWithObject: true });
  const d = strip.data;
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const jag = Array.from({ length: W }, () => rnd());
  for (let x = 0; x < W; x++) {
    const swag = 0.5 + 0.42 * Math.abs(Math.sin((Math.PI * x) / (W / 4))); // four scallops
    const edge = (swag - 0.16 * jag[x] - 0.06 * jag[(x * 7) % W]) * H;
    for (let y = 0; y < H; y++) {
      const i = (y * W + x) * 4;
      d[i + 3] = Math.round(d[i + 3] * (1 - smooth(edge - 5, edge + 2, y)));
    }
  }
  await sharp(d, { raw: strip.info }).resize({ width: 1200 }).webp({ quality: 88, alphaQuality: 95, effort: 6 }).toFile(path.join(OUT, 'garland.webp'));
  console.log('wrote garland.webp');
}

// Vector/brand files that carry no purple are reused as they are.
for (const f of ['brand-placeholder.svg', 'sparkle.svg', 'laurel.svg']) fs.copyFileSync(path.join(SRC, f), path.join(OUT, f));
