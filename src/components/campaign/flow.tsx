'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { sound } from '@/lib/sound';
import type { CampaignGateway, PublicCampaign, ResultView, SealedDraw } from '@/lib/types';
import { canTransition, STEP_OF, type JourneyState, type Step } from './journey';
import { useHydrated } from '@/lib/use-hydrated';
import type { ThemeManifest } from '@/themes/registry';

export type { Step, JourneyState } from './journey';

export interface Flow {
  campaign: PublicCampaign;
  theme: ThemeManifest;
  gateway: CampaignGateway;
  /** Navigation is injected: router in production, in-memory state in the isolated demo. */
  go: (step: Step, opts?: { replace?: boolean }) => void;
  /** Draw just committed by the server, still sealed: handed from gift selection to the opening animation and the mystery coupon. No reward inside. */
  sealed: SealedDraw | null;
  setSealed: (d: SealedDraw | null) => void;
  /** Result the customer has just revealed by tapping the coupon. */
  current: ResultView | null;
  setCurrent: (r: ResultView | null) => void;
  /**
   * Guarded journey transition. Returns false (and does nothing) when the move is not in the transition table,
   * e.g. GIFT_OPENING → RESULT. When it is allowed and the target lives on another screen, it navigates there.
   */
  advance: (to: JourneyState, opts?: { replace?: boolean }) => boolean;
  /** A screen declares the state it starts in after a fresh load; later moves go through advance(). */
  enter: (state: JourneyState) => void;
  journey: () => JourneyState;
  /** Recovery only: put the journey where the server says the customer is (after a refresh, a lost response, a new login). */
  resume: (to: JourneyState, opts?: { replace?: boolean }) => void;
  /** Which part of the result screen opens next: the latest result or the separate history list. */
  resultView: 'latest' | 'history';
  setResultView: (v: 'latest' | 'history') => void;
  /** Present only in the internal demo: persistent simulation label. */
  simulationLabel: string | null;
}

const Ctx = createContext<Flow | null>(null);
export const useFlow = (): Flow => {
  const f = useContext(Ctx);
  if (!f) throw new Error('FlowProvider missing');
  return f;
};

export function FlowProvider(props: Omit<Flow, 'current' | 'setCurrent' | 'sealed' | 'setSealed' | 'advance' | 'enter' | 'journey' | 'resume' | 'resultView' | 'setResultView'> & { children: ReactNode }) {
  const [sealed, setSealedState] = useState<SealedDraw | null>(null);
  const setSealed = useCallback((d: SealedDraw | null) => setSealedState(d), []);
  const state = useRef<JourneyState | null>(null);
  const go = props.go;
  const enter = useCallback((s: JourneyState) => { state.current = s; }, []);
  const journey = useCallback((): JourneyState => state.current ?? 'LANDING', []);
  const advance = useCallback((to: JourneyState, opts?: { replace?: boolean }): boolean => {
    const from = state.current ?? 'LANDING';
    if (!canTransition(from, to)) return false;
    state.current = to;
    if (STEP_OF[from] !== STEP_OF[to]) go(STEP_OF[to], opts);
    return true;
  }, [go]);
  const resume = useCallback((to: JourneyState, opts?: { replace?: boolean }) => { state.current = to; go(STEP_OF[to], opts); }, [go]);
  const [current, setCurrentState] = useState<ResultView | null>(null);
  const setCurrent = useCallback((r: ResultView | null) => setCurrentState(r), []);
  const [resultView, setResultView] = useState<'latest' | 'history'>('latest');
  const { children, ...rest } = props;
  return <Ctx.Provider value={{ ...rest, current, setCurrent, sealed, setSealed, advance, enter, journey, resume, resultView, setResultView }}>{children}</Ctx.Provider>;
}

/** Stage chrome shared by every screen: themed background, logo header, optional simulation watermark. No device frame. */
export function Stage({ children, subdued = false, scene = 'plain' }: { children: ReactNode; subdued?: boolean; /** Which full-stage scene sits behind the screen. Scenes the theme does not supply fall back to the plain background. */ scene?: 'plain' | 'landing' | 'select' | 'opening' }) {
  const { campaign, theme, simulationLabel } = useFlow();
  const hydrated = useHydrated();
  const t = theme.tokens;
  const sc = theme.assets.scenes ?? {};
  const sceneArt = scene === 'landing' ? [sc.landingMobile, sc.landing] : scene === 'select' ? [sc.selectMobile, sc.select] : scene === 'opening' ? [sc.openingMobile, sc.opening] : [];
  const sceneOn = Boolean(sceneArt[0] ?? sceneArt[1]);
  const style = {
    '--ink': t.ink, '--deep': t.deep, '--primary': t.primary, '--accent': t.accent, '--gold': t.gold, '--ivory': t.ivory, '--lavender': t.lavender, '--green': t.green ?? t.primary, '--emerald': t.emerald ?? t.deep,
    '--bg-mobile': `url("${theme.assets.mobileBackground}")`, '--bg-desktop': `url("${theme.assets.background}")`, '--coupon': `url("${theme.assets.coupon}")`,
    ...(theme.assets.snowFloor ? { '--snow': `url("${theme.assets.snowFloor}")` } : {}),
    ...(theme.assets.laurel ? { '--laurel': `url("${theme.assets.laurel}")` } : {}),
    ...(theme.assets.mysteryCoupon ? { '--mystery': `url("${theme.assets.mysteryCoupon}")` } : {}),
    ...(theme.assets.couponBack ? { '--coupon-back': `url("${theme.assets.couponBack}")` } : {}),
    ...(theme.assets.bow ? { '--bow': `url("${theme.assets.bow}")` } : {}),
    ...(theme.assets.revealGlow ? { '--reveal-glow': `url("${theme.assets.revealGlow}")` } : {}),
    ...(sceneOn ? { '--scene-mobile': `url("${sceneArt[0] ?? sceneArt[1]}")`, '--scene-desktop': `url("${sceneArt[1] ?? sceneArt[0]}")` } : {}),
    '--open-ms': `${theme.animationMs}ms`, '--reveal-ms': `${theme.revealMs ?? 1000}ms`,
  } as CSSProperties;
  return (
    <div className="cs-root" style={style} data-theme={theme.key} data-hydrated={hydrated}>
      <div className="cs-backdrop" aria-hidden="true" />
      <div className="cs-stage" data-subdued={subdued} data-scene={sceneOn ? scene : 'plain'}>
        {/* Photographic scene, sized exactly like the art (9:16, anchored bottom-centre) so gifts placed on its floor line up. */}
        <div className="cs-scenery" aria-hidden="true" />
        {/* The brand logo sits in the corner, except on the first screen where it is centred above the title. */}
        <header className="cs-header" data-logo={scene === 'landing' || campaign.logoCentered ? 'center' : 'corner'}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={(scene === 'landing' || campaign.logoCentered ? null : campaign.brandLogoCompact) ?? campaign.brandLogo ?? theme.assets.logo} data-compact={scene !== 'landing' && !campaign.logoCentered && campaign.brandLogoCompact ? 'true' : undefined} alt={`${campaign.title} — โลโก้แบรนด์`} width={130} height={32} />
          <div className="cs-header-tools">
            {simulationLabel ? <span className="cs-badge">DEMO ONLY</span> : campaign.mock ? <span className="cs-badge">ข้อมูลตัวอย่าง</span> : null}
            <SoundToggle />
          </div>
        </header>
        {children}
        {simulationLabel ? (
          <>
            <div className="cs-watermark-overlay" aria-hidden="true"><span>ภาพจำลอง • SIMULATION</span></div>
            <footer className="cs-watermark" data-testid="simulation-watermark">{simulationLabel}</footer>
          </>
        ) : null}
      </div>
    </div>
  );
}

/** Mute / un-mute button in the corner of every screen. The music itself starts with the customer's first tap. */
function SoundToggle() {
  const muted = useSyncExternalStore(sound.subscribe, sound.isMuted, () => false);
  useEffect(() => {
    const unlock = () => sound.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, []);
  return (
    <button type="button" className="cs-sound" data-testid="sound-toggle" aria-pressed={muted} aria-label={muted ? 'เปิดเสียง' : 'ปิดเสียง'} title={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
      onClick={() => sound.setMuted(!muted)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 9.500h3.200L12 5.500v13l-4.800-4H4z" />
        {muted ? <path d="M16 9.500l5 5M21 9.500l-5 5" /> : <path d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11" />}
      </svg>
    </button>
  );
}

export function Art({ src, className, alt = '' }: { src: string; className?: string; alt?: string }) {
  // Decorative theme art: plain <img> keeps SVG crisp and avoids an image optimiser round-trip.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} className={className} alt={alt} aria-hidden={alt === '' ? true : undefined} draggable={false} />;
}

export function Spinner() { return <span className="cs-spinner" aria-hidden="true" />; }
