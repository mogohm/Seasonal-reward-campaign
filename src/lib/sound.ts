// Background music and sound effects for the customer flow (marketing review, 22 Dec 2026).
// Everything is synthesised in the browser with the Web Audio API: no audio file, no network request, nothing
// generated online. The tune is the traditional carol "We Wish You a Merry Christmas" (public domain) played as
// a quiet music box. Browsers only allow sound after a tap, so the music starts with the customer's first tap.
export type Sfx = 'select' | 'open' | 'reveal';

const KEY = 'srw:sound';
/** Deliberately low: the brief asks for music that is "not loud". */
const BGM_LEVEL = 0.1;
const SFX_LEVEL = 0.28;
const BEAT = 0.62; // seconds per quarter note

// [semitones from A4, beats]. One pass = 24 beats, then it loops.
const D5 = 5, E5 = 7, FS5 = 9, G5 = 10, A5 = 12, B5 = 14, C6 = 15;
const TUNE: [number, number][] = [
  [D5, 1],
  [G5, 1], [G5, .5], [A5, .5], [G5, .5], [FS5, .5],
  [E5, 1], [E5, 1], [E5, 1],
  [A5, 1], [A5, .5], [B5, .5], [A5, .5], [G5, .5],
  [FS5, 1], [D5, 1], [D5, 1],
  [B5, 1], [B5, .5], [C6, .5], [B5, .5], [A5, .5],
  [G5, 1], [E5, 1], [D5, .5], [D5, .5],
  [E5, 1], [A5, 1], [FS5, 1],
  [G5, 2],
];
// Soft bass note on the first beat of each bar (beat offset, semitones from A4).
const BASS: [number, number][] = [[1, -14], [4, -21], [7, -12], [10, -19], [13, -14], [16, -21], [19, -19], [22, -14]];
const LOOP_BEATS = 24;
const hz = (semi: number) => 440 * 2 ** (semi / 12);

let ctx: AudioContext | null = null;
let music: GainNode | null = null;
let effects: GainNode | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let loopStart = 0;
let scheduled = 0; // index of the next note event to schedule, counted across loops
let unlocked = false;
let muted = false;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try { muted = localStorage.getItem(KEY) === 'off'; } catch { /* private mode: keep the default */ }
}

/** A music-box style note: sine with two quiet overtones and a fast-decaying envelope. */
function note(out: GainNode, freq: number, at: number, length: number, level: number) {
  if (!ctx) return;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  g.connect(out);
  for (const [mult, amp] of [[1, 1], [2, 0.28], [4, 0.08]] as const) {
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq * mult;
    og.gain.value = amp;
    o.connect(og); og.connect(g);
    o.start(at); o.stop(at + length + 0.05);
  }
}

// Flattened event list for one loop: [beat offset, semitone, beats, level]
const EVENTS: [number, number, number, number][] = (() => {
  const ev: [number, number, number, number][] = [];
  let beat = 0;
  for (const [semi, len] of TUNE) { ev.push([beat, semi, len, 0.5]); beat += len; }
  for (const [b, semi] of BASS) ev.push([b, semi, 3, 0.32]);
  return ev.sort((a, b) => a[0] - b[0]);
})();

function schedule() {
  if (!ctx || !music || ctx.state !== 'running') return;
  const horizon = ctx.currentTime + 0.6;
  for (;;) {
    const loop = Math.floor(scheduled / EVENTS.length);
    const [beat, semi, len, level] = EVENTS[scheduled % EVENTS.length]!;
    const at = loopStart + (loop * LOOP_BEATS + beat) * BEAT;
    if (at > horizon) break;
    if (at >= ctx.currentTime - 0.05) note(music, hz(semi), Math.max(at, ctx.currentTime), Math.max(1.1, len * BEAT * 1.6), level);
    scheduled++;
  }
}

function startMusic() {
  if (!ctx || timer) return;
  loopStart = ctx.currentTime + 0.15;
  scheduled = 0;
  schedule();
  timer = setInterval(schedule, 200);
}

function apply() {
  if (!ctx) return;
  const audible = unlocked && !muted && (typeof document === 'undefined' || document.visibilityState === 'visible');
  if (audible) { void ctx.resume().then(startMusic).catch(() => { /* stays silent */ }); }
  else {
    // Suspending pauses the tune where it is and guarantees silence (also for effects).
    void ctx.suspend().catch(() => { /* already closed */ });
  }
}

function ensure(): boolean {
  if (ctx) return true;
  if (typeof window === 'undefined') return false;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return false;
  try {
    ctx = new AC();
    music = ctx.createGain(); music.gain.value = BGM_LEVEL; music.connect(ctx.destination);
    effects = ctx.createGain(); effects.gain.value = SFX_LEVEL; effects.connect(ctx.destination);
    document.addEventListener('visibilitychange', apply);
    return true;
  } catch { ctx = null; return false; }
}

export const sound = {
  isMuted(): boolean { load(); return muted; },
  subscribe(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; },
  /** Call from a user gesture (tap / key). Starts the music unless the customer muted it. Safe to call repeatedly. */
  unlock(): void {
    load();
    if (muted && !ctx) { unlocked = true; return; } // muted: do not even create an audio context
    if (!ensure()) return;
    unlocked = true;
    apply();
  },
  setMuted(next: boolean): void {
    load();
    muted = next;
    try { localStorage.setItem(KEY, next ? 'off' : 'on'); } catch { /* not persisted */ }
    // The toggle itself is a user gesture, so un-muting may start the music right away.
    if (!next) { unlocked = true; ensure(); }
    apply();
    listeners.forEach((fn) => fn());
  },
  /** Short effect on top of the music. Silent when muted or before the first tap. */
  play(name: Sfx): void {
    load();
    if (muted || !unlocked || !ensure() || !ctx || !effects || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.01;
    if (name === 'select') {
      // two bright bell notes
      note(effects, hz(19), t, 0.5, 0.6);
      note(effects, hz(24), t + 0.09, 0.7, 0.55);
    } else if (name === 'open') {
      // rising sparkle while the box opens
      [7, 10, 14, 19, 22, 26, 31].forEach((s, i) => note(effects!, hz(s), t + i * 0.13, 0.6, 0.34));
    } else {
      // warm chord with a little flourish when the coupon turns over
      [3, 7, 10, 15].forEach((s) => note(effects!, hz(s), t, 1.6, 0.36));
      [22, 27, 31].forEach((s, i) => note(effects!, hz(s), t + 0.12 + i * 0.1, 0.9, 0.3));
    }
  },
};
