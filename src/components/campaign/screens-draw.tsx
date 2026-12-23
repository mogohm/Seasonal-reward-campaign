'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { GatewayError, type MeState, type ResultsBundle, type ResultView, type SealedDraw } from '@/lib/types';
import { mayRequestDraw, mayRequestReveal, resumeState } from './journey';
import { formatDateTime, msg, pickStable } from '@/lib/messages';
import { giftArtFor } from '@/themes/registry';
import { Art, Spinner, Stage, useFlow } from './flow';
import { sound } from '@/lib/sound';

/** One idempotency key per intent, kept for the tab session so a retry after a lost response reuses it. */
function keyForIntent(intentId: string): string {
  const k = `srw:idem:${intentId}`;
  try {
    const existing = sessionStorage.getItem(k);
    if (existing) return existing;
    const fresh = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
    sessionStorage.setItem(k, fresh);
    return fresh;
  } catch {
    return crypto.randomUUID().replace(/-/g, '');
  }
}

function useSessionGuard() {
  const { go } = useFlow();
  return useCallback((e: unknown): boolean => {
    const code = (e as GatewayError)?.code;
    if (code === 'SESSION_EXPIRED' || code === 'UNAUTHENTICATED') { go('landing', { replace: true }); return true; }
    if (code === 'TERMS_REQUIRED') { go('terms', { replace: true }); return true; }
    return false;
  }, [go]);
}

/* ───────────────────────── 04 Gift selection ───────────────────────── */
export function GiftsScreen() {
  const { gateway, go, theme, campaign, setSealed, setResultView, advance, enter, resume, journey } = useFlow();
  const guard = useSessionGuard();
  const [me, setMe] = useState<MeState | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [error, setError] = useState<{ code: string; text: string } | null>(null);
  const inFlight = useRef(false);
  useEffect(() => { enter('GIFT_SELECTION'); }, [enter]);

  const refresh = useCallback(async (): Promise<MeState | null> => {
    try {
      const s = await gateway.me();
      // Server state decides where the customer belongs: a sealed coupon first, then an undelivered result,
      // then selection. A committed draw is never drawn again.
      const target = resumeState(s);
      if (target === 'COUPON_READY' || target === 'TERMS_REQUIRED' || s.status === 'RESULT_PENDING' || (s.status === 'NO_CHANCES' && s.hasHistory)) {
        setResultView('latest'); resume(target, { replace: true }); return s;
      }
      setMe(s);
      return s;
    } catch (e) {
      if (!guard(e)) setError({ code: 'NETWORK', text: msg('NETWORK') });
      return null;
    }
  }, [gateway, guard, resume, setResultView]);
  useEffect(() => { void refresh(); }, [refresh]);

  async function choose(giftNo: number) {
    // Server decides the outcome; the box number is presentation only. One request per chance: the ref blocks
    // repeated taps immediately, and the journey guard refuses a draw from any state but GIFT_SELECTION.
    if (inFlight.current || !me?.intentId || !mayRequestDraw(journey())) return;
    if (!advance('DRAW_PENDING')) return;
    inFlight.current = true;
    sound.play('select');
    setChosen(giftNo); setError(null);
    try {
      const out = await gateway.draw(me.intentId, giftNo, keyForIntent(me.intentId));
      // The opening sequence starts only now, after the server confirmed a committed draw. The answer holds
      // an opaque handle; the reward itself stays on the server until the coupon is tapped.
      setSealed(out.draw);
      setResultView('latest');
      if (out.draw.revealed) resume('RESULT', { replace: true });
      else advance('GIFT_OPENING', { replace: true });
    } catch (e) {
      const ge = e as GatewayError;
      if (guard(e)) return;
      if (ge.code === 'NETWORK') {
        // The draw may or may not have committed: never re-roll blindly. Ask the server what happened first.
        setError({ code: 'NETWORK', text: msg('NETWORK') });
      } else if (ge.code === 'POOL_UNAVAILABLE') {
        setError({ code: ge.code, text: msg(ge.code) });
        setChosen(null); advance('GIFT_SELECTION');
      } else {
        setError({ code: ge.code, text: msg(ge.code, ge.message) });
        setChosen(null); advance('GIFT_SELECTION');
        void refresh();
      }
    } finally { inFlight.current = false; }
  }

  async function recover() {
    setError(null);
    const s = await refresh(); // a committed draw → redirects to its sealed coupon (or result)
    if (s && s.status === 'CAN_DRAW') { setChosen(null); enter('GIFT_SELECTION'); } // nothing was committed: the same intent/key may be retried
  }

  const count = campaign.giftCount;
  const gifts = useMemo(() => Array.from({ length: count }, (_, i) => giftArtFor(theme, i + 1)), [count, theme]);
  const canDraw = me?.status === 'CAN_DRAW' && chosen === null;

  return (
    <Stage scene="select">
      <main className="cs-screen" data-screen="gifts" data-journey={chosen === null ? 'GIFT_SELECTION' : 'DRAW_PENDING'}>
        <h1 className="cs-title gold">เลือกกล่องของขวัญ<br /><span className="cs-rule">1 กล่อง</span></h1>
        <p className="cs-remaining" role="status" aria-live="polite" data-testid="remaining">{campaign.copy.chancesText ?? <>สิทธิ์คงเหลือ {me ? me.remaining : '–'} ครั้ง</>}</p>
        {me && me.status === 'NO_CHANCES' ? <p className="cs-state" role="status">{campaign.copy.alreadyJoinedText ?? msg('NO_CHANCES')}</p> : null}
        {me && me.status === 'CAMPAIGN_NOT_ACTIVE' ? <p className="cs-state" role="status">{msg('CAMPAIGN_NOT_ACTIVE')}</p> : null}
        {/* The tree is part of the scene. Each gift is its own button standing on the scene's floor (no floating). */}
        <div className="cs-floor">
          <div className="cs-gifts" data-count={count} role="group" aria-label="กล่องของขวัญ ทุกกล่องมีโอกาสเท่ากัน">
            {gifts.map((g, i) => (
              <button key={i} type="button" className="cs-gift" disabled={!canDraw && chosen !== i + 1} aria-disabled={!canDraw} data-chosen={chosen === i + 1}
                aria-label={`เลือกกล่องของขวัญ ${i + 1}`} onClick={() => void choose(i + 1)}>
                <Art src={g.closed} />
              </button>
            ))}
          </div>
        </div>
        <div className="cs-spacer" />
        {chosen !== null && !error ? <p className="cs-muted" role="status"><Spinner /> กำลังเปิดกล่อง…</p> : null}
        {error ? (
          <div className="cs-error" role="alert" data-testid="draw-error">
            <p>{error.text}</p>
            {error.code === 'NETWORK' ? <button type="button" className="cs-btn secondary" style={{ marginTop: 10 }} onClick={() => void recover()}>ตรวจสอบผลอีกครั้ง</button> : null}
          </div>
        ) : null}
        {chosen === null && !error && canDraw ? <p className="cs-sub cs-hint">แตะเพื่อเลือกกล่องที่คุณต้องการ</p> : null}
        {me?.hasHistory ? <button type="button" className="cs-btn secondary" onClick={() => { setResultView('history'); go('result'); }}>ดูประวัติรางวัลเดิม</button> : null}
      </main>
    </Stage>
  );
}

/** A committed draw that is still sealed, found again from the server after a refresh. Null = nothing sealed (state moved on). */
function useSealedDraw(): SealedDraw | null {
  const { gateway, sealed, setSealed, resume, setResultView } = useFlow();
  const guard = useSessionGuard();
  const [draw, setDraw] = useState<SealedDraw | null>(sealed);
  useEffect(() => {
    if (draw) return;
    let alive = true;
    (async () => {
      try {
        const me = await gateway.me();
        if (!alive) return;
        if (me.status === 'REVEAL_PENDING') {
          const b = await gateway.results();
          const d = b.sealed.find((x) => x.reference === me.pendingReference) ?? b.sealed[0];
          if (!alive) return;
          if (d) { setSealed(d); setDraw(d); return; }
        }
        // Nothing sealed: the server says where this customer belongs (revealed result, selection, …).
        const target = resumeState(me);
        setResultView('latest');
        resume(target === 'COUPON_READY' || target === 'ERROR' ? 'RESULT' : target, { replace: true });
      } catch (e) { if (alive && !guard(e)) resume('GIFT_SELECTION', { replace: true }); }
    })();
    return () => { alive = false; };
  }, [draw, gateway, guard, resume, setSealed, setResultView]);
  return draw;
}

const prefersReducedMotion = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Sealed coupon face shared by the opening sequence (decorative) and the reveal screen (the tap target). No reward data in it. */
function MysteryCouponFace() {
  return (
    <span className="cs-mystery-face">
      <b aria-hidden="true">?</b>
    </span>
  );
}

/* ───────────────────────── 05 Opening animation (mandatory, not skippable) ───────────────────────── */
export function OpeningScreen() {
  const { theme, advance, enter, campaign } = useFlow();
  const draw = useSealedDraw();
  useEffect(() => { enter('GIFT_OPENING'); }, [enter]);

  // One timer per committed draw. There is no skip control and no tap handler on this screen, so nothing the
  // customer does can shorten or restart the sequence. Its only exit is the sealed coupon (COUPON_READY):
  // the transition table refuses GIFT_OPENING → RESULT.
  const reference = draw?.reference ?? null;
  useEffect(() => {
    if (!reference) return;
    sound.play('open');
    const t = setTimeout(() => { advance('COUPON_READY', { replace: true }); }, prefersReducedMotion() ? 900 : theme.animationMs);
    return () => clearTimeout(t);
  }, [reference, advance, theme.animationMs]);

  const art = giftArtFor(theme, draw?.giftNo ?? 1);
  return (
    <Stage scene="opening">
      <main className="cs-screen cs-opening" data-screen="opening" data-journey="GIFT_OPENING">
        <h1 className="cs-title" role="status" aria-live="polite">กำลังเปิด<br />กล่องของขวัญ</h1>
        <p className="cs-sub">{campaign.copy.openingSub ?? 'เพื่อรับคูปองพิเศษ...'}</p>
        <div className="cs-spacer" />
        {draw ? (
          <div className="cs-box" aria-hidden="true" data-testid="opening-box">
            {/* Layers, back to front: light burst rising from the mouth of the box, box body, light from inside, rising
                coupon, front wall of the box (so the coupon comes out from inside it), lid, closed box (shown first,
                then swapped out), particles. */}
            <div className="glow" />
            <Art src={art.body} className="body" />
            <div className="inner" />
            <div className="cs-mystery rise"><MysteryCouponFace /></div>
            <Art src={art.body} className="body front" />
            <Art src={art.lid} className="lid" />
            <Art src={art.closed} className="closed" />
            <Art src={theme.assets.sparkle} className="spark" />
            <Art src={theme.assets.sparkle} className="spark s2" />
            <Art src={theme.assets.sparkle} className="spark s3" />
            <Art src={theme.assets.sparkle} className="spark s4" />
            {Array.from({ length: 10 }, (_, i) => <span key={i} className="mote" style={{ '--i': i } as CSSProperties} />)}
          </div>
        ) : <div className="cs-box" aria-hidden="true" />}
        <div className="cs-progress" aria-hidden="true" />
        <div className="cs-spacer" />
      </main>
    </Stage>
  );
}

/* ───────────────────────── 06 Mystery coupon reveal ───────────────────────── */
export function CouponScreen() {
  const { gateway, theme, setSealed, setCurrent, setResultView, advance, enter, journey } = useFlow();
  const guard = useSessionGuard();
  const draw = useSealedDraw();
  const [phase, setPhase] = useState<'ready' | 'revealing'>('ready');
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  useEffect(() => { enter('COUPON_READY'); }, [enter]);

  /**
   * The only way forward from this screen. There is no timer: the coupon waits until its owner taps it.
   * The tap asks the server for the reward that the draw already committed — it does not draw anything.
   */
  async function reveal() {
    if (busy.current || !draw || !mayRequestReveal(journey())) return;
    if (!advance('COUPON_REVEALING')) return;
    busy.current = true;
    sound.play('reveal');
    setPhase('revealing'); setError(null);
    const played = new Promise<void>((r) => setTimeout(r, prefersReducedMotion() ? 300 : theme.revealMs ?? 1000));
    try {
      const [result] = await Promise.all([gateway.reveal(draw.reference), played]);
      setCurrent(result);
      setSealed(null);
      setResultView('latest');
      advance('RESULT', { replace: true });
    } catch (e) {
      if (guard(e)) return;
      // The coupon stays sealed on screen. Tapping again repeats the same idempotent reveal.
      advance('COUPON_READY');
      setPhase('ready');
      setError(msg((e as GatewayError).code === 'NETWORK' ? 'NETWORK_REVEAL' : (e as GatewayError).code, (e as GatewayError).message));
    } finally { busy.current = false; }
  }

  return (
    <Stage scene="opening">
      <main className="cs-screen cs-coupon" data-screen="coupon" data-journey={phase === 'ready' ? 'COUPON_READY' : 'COUPON_REVEALING'}>
        <h1 className="cs-title">คูปองปริศนา</h1>
        <p className="cs-sub" role="status" aria-live="polite">{phase === 'ready' ? 'แตะคูปองเพื่อเปิดดูรางวัลของคุณ' : 'กำลังเปิดคูปอง…'}</p>
        <div className="cs-reveal" data-phase={phase}>
          <div className="rays" aria-hidden="true" />
          {draw ? (
            <button type="button" className="cs-mystery" data-testid="mystery-coupon" onClick={() => void reveal()}
              aria-label="คูปองรางวัลที่ยังไม่เปิด แตะเพื่อเปิดดูรางวัล" aria-disabled={phase !== 'ready'} aria-busy={phase !== 'ready'}>
              <span className="flip">
                <MysteryCouponFace />
                <span className="cs-mystery-back" aria-hidden="true" />
              </span>
            </button>
          ) : <p className="cs-sub" role="status"><Spinner /> กำลังเตรียมคูปอง…</p>}
          <div className="flash" aria-hidden="true" />
          <div className="cs-confetti" aria-hidden="true">{Array.from({ length: 18 }, (_, i) => <span key={i} style={{ '--i': i } as CSSProperties} />)}</div>
        </div>
        {error ? <p className="cs-error" role="alert" data-testid="reveal-error">{error}</p> : null}
        {/* Same idempotent reveal as tapping the coupon itself: a second way to do the one thing this screen allows. */}
        <button type="button" className="cs-btn cs-tap" data-testid="reveal-button" disabled={!draw || phase !== 'ready'} onClick={() => void reveal()}>{phase === 'ready' ? 'เปิดดูรางวัล' : <><Spinner />กำลังเปิดคูปอง…</>}</button>
        <div className="cs-spacer" />
      </main>
    </Stage>
  );
}

/* ───────────────────────── 07 Result ───────────────────────── */
const IconCapture = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 8V5.500A1.500 1.500 0 0 1 5.500 4H8M16 4h2.500A1.500 1.500 0 0 1 20 5.500V8M20 16v2.500a1.500 1.500 0 0 1-1.500 1.500H16M8 20H5.500A1.500 1.500 0 0 1 4 18.500V16" strokeLinecap="round" /><circle cx="12" cy="12" r="3.200" /></svg>
);
const IconCopy = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><rect x="8.500" y="8.500" width="11.500" height="11.500" rx="2.200" /><path d="M15.500 8.500V6.200A2.200 2.200 0 0 0 13.300 4H6.200A2.200 2.200 0 0 0 4 6.200v7.100a2.200 2.200 0 0 0 2.200 2.200h2.300" /></svg>
);

export function ResultScreen() {
  const { gateway, go, campaign, current, setCurrent, simulationLabel, resultView, setResultView, enter, resume } = useFlow();
  const guard = useSessionGuard();
  const [bundle, setBundle] = useState<ResultsBundle | null>(null);
  const [selected, setSelected] = useState<string | null>(current?.reference ?? null);
  const [seenRef, setSeenRef] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const resultViewRef = useRef(resultView);

  const load = useCallback(() => {
    setError(null);
    gateway.results().then((b) => {
      // A sealed coupon is never bypassed: its content is not in this bundle, and the customer is taken back to it.
      if (b.sealed.length && resultViewRef.current !== 'history') { resume('COUPON_READY', { replace: true }); return; }
      setBundle(b); setSelected((s) => s ?? b.results.find((r) => !r.acknowledged)?.reference ?? b.results[0]?.reference ?? null); })
      .catch((e) => { if (!guard(e)) setError(msg((e as GatewayError).code, (e as GatewayError).message)); });
  }, [gateway, guard, resume]);
  useEffect(load, [load]);

  const history = resultView === 'history';
  useEffect(() => { resultViewRef.current = resultView; enter(history ? 'HISTORY' : 'RESULT'); }, [enter, history, resultView]);
  const result = bundle?.results.find((r) => r.reference === selected) ?? null;
  const isSeen = (r: ResultView) => r.acknowledged || r.reference === seenRef;
  const unseen = bundle?.results.find((r) => !isSeen(r)) ?? null;
  const canContinue = Boolean(bundle && bundle.remaining > 0 && campaign.state === 'ACTIVE');

  // A result counts as delivered once it is on its owner's screen. Telling the server right then (idempotent)
  // means a customer who comes back later with chances left starts at gift selection, while a committed draw
  // whose result never reached the screen is still recovered first. Drawing always needs an explicit tap.
  const toMark = !history && result && !isSeen(result) ? result.reference : null;
  useEffect(() => {
    if (!toMark) return;
    let alive = true;
    gateway.acknowledge(toMark).then(() => { if (alive) setSeenRef(toMark); }).catch(() => { /* retried by the next-gift action */ });
    return () => { alive = false; };
  }, [gateway, toMark]);

  async function copy(label: string, value: string) {
    try { await navigator.clipboard.writeText(value); setToast(`คัดลอก${label}แล้ว`); }
    catch { setToast(`คัดลอกไม่สำเร็จ กรุณาคัดลอกด้วยตนเอง`); }
  }

  /** Explicit "next gift": makes sure the shown result is acknowledged, then opens gift selection. Never auto-draws. */
  async function next() {
    if (busy) return;
    setBusy(true);
    try {
      if (unseen) await gateway.acknowledge(unseen.reference);
      setCurrent(null);
      setResultView('latest');
      go('gifts');
    } catch (e) { if (!guard(e)) setError(msg((e as GatewayError).code, (e as GatewayError).message)); }
    finally { setBusy(false); }
  }

  const copyOf = campaign.copy;
  // Brief wording: one of several lines, chosen by the reference so the same result always reads the same.
  const winHeadline = result ? pickStable(copyOf.winHeadlines, result.reference) : null;
  const noRewardLine = result ? pickStable(copyOf.noRewardMessages, result.reference) : null;
  const rewardLine = result?.reward && copyOf.rewardLine ? copyOf.rewardLine.replace('{value}', result.reward.displayValue) : null;
  const viaCs = campaign.claimViaCs;
  const byNickname = campaign.verifyBy === 'NICKNAME';
  const contactLabel = copyOf.contactLabel ?? 'ติดต่อแอดมินรับคูปอง';
  // A confirmed contact link opens for real; a mock campaign's placeholder link and the demo never do.
  const contactHref = simulationLabel ? null : campaign.contactUrl ?? (!campaign.mock ? bundle?.csUrl ?? null : null);
  const rewardLabel = (r: ResultView) => (r.reward ? `${r.reward.name} ${r.reward.displayValue}` : msg('NO_REWARD'));

  return (
    <Stage>
      <main className="cs-screen" data-screen={history ? 'history' : 'result'} data-seen={Boolean(result && isSeen(result))}>
        {error ? <div className="cs-error" role="alert"><p>{error}</p><button type="button" className="cs-btn secondary" style={{ marginTop: 10 }} onClick={load}>ลองอีกครั้ง</button></div> : null}
        {!bundle && !error ? <p className="cs-sub" role="status"><Spinner /> กำลังโหลดผลรางวัล…</p> : null}
        {bundle && history ? (
          <>
            <h1 className="cs-title">ประวัติรางวัลของคุณ</h1>
            {bundle.results.length ? (
              <section className="cs-history" aria-label="ประวัติผลรางวัล" data-testid="history">
                {bundle.results.map((r) => (
                  <button key={r.reference} type="button" onClick={() => { setSelected(r.reference); setResultView('latest'); }}>
                    <b>ครั้งที่ {r.chanceNo}: {rewardLabel(r)}</b>
                    <small>{formatDateTime(r.createdAt, campaign.timezone)} • {r.reference}</small>
                  </button>
                ))}
              </section>
            ) : <p className="cs-state" role="status">ยังไม่มีผลรางวัล</p>}
            {canContinue ? <button type="button" className="cs-btn" disabled={busy} onClick={() => void next()}>{busy ? <Spinner /> : null}กลับไปเลือกกล่อง (เหลือ {bundle.remaining} สิทธิ์)</button> : null}
            <button type="button" className="cs-btn secondary" onClick={() => go('landing')}>กลับหน้าหลัก</button>
          </>
        ) : null}
        {bundle && !history && !result ? (
          <>
            <h1 className="cs-title">ยังไม่มีผลรางวัล</h1>
            {canContinue ? <button type="button" className="cs-btn" onClick={() => go('gifts')}>ไปเลือกกล่องของขวัญ</button> : <p className="cs-state" role="status">{campaign.state === 'ACTIVE' ? (copyOf.alreadyJoinedText ?? msg('NO_CHANCES')) : campaign.state === 'ENDED' && copyOf.endedText ? copyOf.endedText : msg(campaign.state)}</p>}
            <button type="button" className="cs-btn secondary" onClick={() => go('landing')}>กลับหน้าหลัก</button>
          </>
        ) : null}
        {bundle && !history && result ? (
          <>
            {/* Coming back after the only chance was used: say so, and still show the result that was committed then. */}
            {result.acknowledged && bundle.remaining === 0 && copyOf.alreadyJoinedText ? <p className="cs-state" role="status" data-testid="already-joined">{copyOf.alreadyJoinedText}</p> : null}
            {result.outcome === 'COUPON' && result.reward ? (
              <>
                {winHeadline
                  ? <h1 className="cs-title cs-congrats" data-testid="win-headline">{winHeadline}</h1>
                  : <h1 className="cs-title cs-congrats">ยินดีด้วย!<span className="gold">คุณได้รับคูปอง</span></h1>}
                <div className="cs-voucher-wrap">
                  {copyOf.couponTitle ? (
                    <section className="cs-voucher" data-layout="titled" aria-label="รางวัลที่ได้รับ" data-testid="voucher">
                      <b data-testid="coupon-title">{copyOf.couponTitle}</b>
                      <p className="cs-voucher-line" data-testid="coupon-line"><i>{result.reward.name}</i> <strong>{result.reward.displayValue}</strong> <i>{result.reward.conditions}</i></p>
                      {copyOf.creditNote ? <span data-testid="credit-note">{copyOf.creditNote}</span> : null}
                    </section>
                  ) : (
                    <section className="cs-voucher" aria-label="รางวัลที่ได้รับ" data-testid="voucher">
                      <b>{result.reward.name}</b>
                      <strong>{result.reward.displayValue}</strong>
                      <span>{result.reward.conditions}</span>
                    </section>
                  )}
                </div>
                {rewardLine ? <p className="cs-reward-line" data-testid="reward-line">{rewardLine}</p> : null}
                {copyOf.creditNote && !copyOf.couponTitle ? <p className="cs-credit-note" data-testid="credit-note">{copyOf.creditNote}</p> : null}
              </>
            ) : (
              <>
                <h1 className="cs-title">ขอบคุณที่ร่วมสนุก</h1>
                {copyOf.noRewardSub ? <p className="cs-sub cs-noreward-sub" data-testid="no-reward-sub">{copyOf.noRewardSub}</p> : null}
                <section className="cs-card cs-noreward" data-testid="no-reward">{noRewardLine ?? msg('NO_REWARD')}</section>
              </>
            )}
            {/* A no-prize result has nothing to claim: campaigns may show the message alone. */}
            {result.outcome !== 'COUPON' && campaign.hideNoRewardDetails ? null : <section className="cs-card cs-data" aria-label="ข้อมูลสำหรับรับสิทธิ์">
              <h2>ข้อมูลสำหรับรับสิทธิ์</h2>
              <dl>
                {bundle.owner.nickname ? <div className="cs-data-row"><dt>{byNickname ? (copyOf.identifierLabel ?? 'Nickname') : 'Nickname'}</dt><dd data-testid="result-nickname">{bundle.owner.nickname}</dd><span /></div> : null}
                {/* A member who signs in with a nickname does not know the internal ID, so it is not shown to them. */}
                {(byNickname && bundle.owner.nickname) || campaign.verifyBy === 'PHONE' ? null : <div className="cs-data-row"><dt>Brand ID</dt><dd data-testid="result-brand-id">{bundle.owner.brandId}</dd><button type="button" className="cs-copy" onClick={() => void copy(' Brand ID', bundle.owner.brandId)} aria-label="คัดลอก Brand ID"><IconCopy /></button></div>}
                <div className="cs-data-row"><dt>เบอร์โทร</dt><dd data-testid="result-mobile">{bundle.owner.mobile}</dd><button type="button" className="cs-copy" onClick={() => void copy('เบอร์โทร', bundle.owner.mobile)} aria-label="คัดลอกเบอร์โทร"><IconCopy /></button></div>
                <div className="cs-data-row"><dt>Reference</dt><dd data-testid="result-reference">{result.reference}</dd><button type="button" className="cs-copy" onClick={() => void copy(' Reference', result.reference)} aria-label="คัดลอก Reference ID"><IconCopy /></button></div>
              </dl>
              {/* "Draw no. N" only helps a member who has more than one chance. */}
              <p className="cs-data-date">{result.chanceNo === 1 && bundle.remaining === 0 ? '' : `ครั้งที่ ${result.chanceNo} • `}วันที่ได้รับ {formatDateTime(result.createdAt, campaign.timezone)}</p>
            </section>}
            <p className="cs-toast" role="status" aria-live="polite" data-testid="result-toast">{toast}</p>
            {result.outcome === 'COUPON' && viaCs ? (
              <>
                <div className="cs-notice"><IconCapture /><p>{campaign.copy.claimInstruction ?? 'กรุณาแคปภาพหน้าจอนี้ และส่งให้แอดมินช่องทางทางการเท่านั้น'}<br /><span>{campaign.copy.resultNotice ?? 'เจ้าหน้าที่จะตรวจสอบ Reference ID จากระบบก่อนมอบสิทธิ์'}</span></p></div>
                {contactHref ? (
                  <a className="cs-btn" href={contactHref} target="_blank" rel="noopener noreferrer" data-testid="cs-link">{contactLabel}</a>
                ) : (
                  <button type="button" className="cs-btn" data-testid="cs-link" onClick={() => setToast(simulationLabel ? 'DEMO: ไม่มีการติดต่อ CS จริง' : bundle.csUrl ? 'ข้อมูลตัวอย่าง: ยังไม่ได้ตั้งค่า CS URL จริง' : 'ยังไม่ได้ตั้งค่าช่องทางติดต่อ')}>{contactLabel}</button>
                )}
              </>
            ) : null}
            {canContinue ? <button type="button" className="cs-btn green" disabled={busy} onClick={() => void next()}>{busy ? <Spinner /> : null}เปิดกล่องถัดไป (เหลือ {bundle.remaining} สิทธิ์)</button> : null}
            <button type="button" className="cs-btn secondary" onClick={() => go('landing')}>กลับหน้าหลัก</button>
            {bundle.results.length > 1 ? <button type="button" className="cs-link" onClick={() => setResultView('history')}>ดูประวัติรางวัลทั้งหมด ({bundle.results.length} ครั้ง)</button> : null}
          </>
        ) : null}
      </main>
    </Stage>
  );
}
