'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { GatewayError, type TermsDoc } from '@/lib/types';
import { formatPeriod, msg } from '@/lib/messages';
import { useHydrated } from '@/lib/use-hydrated';
import { normalizeMobile } from '@/lib/phone';
import { Spinner, Stage, useFlow } from './flow';
import { resumeState } from './journey';

const IconCalendar = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" strokeLinecap="round" /><path d="M8 14h2M14 14h2M8 17h2" strokeLinecap="round" /></svg>
);
const IconGift = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3.5" y="9" width="17" height="4" rx="1" /><path d="M5.5 13v7h13v-7M12 9v11" /><path d="M12 9c-1-3.5-5.5-4-5.5-1.6C6.500 9 9.500 9 12 9Zm0 0c1-3.5 5.500-4 5.500-1.600C17.500 9 14.500 9 12 9Z" /></svg>
);
const IconUser = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4.5 20c1-4 4-5.500 7.500-5.500s6.500 1.500 7.500 5.500" strokeLinecap="round" /></svg>
);
const IconPhone = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="7" y="2.500" width="10" height="19" rx="2.500" /><path d="M11 18.500h2" strokeLinecap="round" /></svg>
);

const IconLock = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.500V7.500a4 4 0 0 1 8 0v3" strokeLinecap="round" /></svg>
);

/* ───────────────────────── 01 Landing ───────────────────────── */
/** The amount inside the headline (e.g. "1,000,000฿") is shown large on its own line. */
function leadParts(text: string) {
  const m = /^(.*?)(\d[\d,.]*\s*(?:฿|บาท)?)(.*)$/.exec(text);
  if (!m) return text;
  return <>{m[1]}<strong className="cs-lead-num">{m[2]}</strong>{m[3]}</>;
}
export function LandingScreen() {
  const { campaign, go } = useFlow();
  const period = campaign.copy.periodText ?? formatPeriod(campaign.startAt, campaign.endAtExclusive, campaign.timezone);
  const active = campaign.state === 'ACTIVE';
  const words = campaign.title.trim().split(/\s+/);
  // Compact reward summary built from the live campaign data (never a hardcoded value or total).
  const values = [...new Set(campaign.rewardsOverview.map((r) => r.displayValue.trim()).filter(Boolean))];
  const summary = values.length ? values.slice(0, 4).join(' • ') + (values.length > 4 ? ' …' : '') : null;
  const termsOpen = campaign.state !== 'MAINTENANCE' && campaign.state !== 'COMING_SOON';
  // Thai has no spaces inside a phrase, so a two-phrase tagline breaks at its single space (as in the reference).
  const tagline = (campaign.copy.tagline ?? '').trim().split(/\s+/);
  return (
    <Stage scene="landing">
      <main className="cs-screen" data-screen="landing">
        {/* The scene behind this screen already holds the tree and the gifts; everything readable is live HTML. */}
        <div className="cs-hero-copy">
          {campaign.copy.eyebrow ? <p className="cs-eyebrow">{campaign.copy.eyebrow}</p> : null}
          <h1 className="cs-headline" data-words={campaign.copy.landingTitle ? 1 : words.length}>{campaign.copy.landingTitle ? campaign.copy.landingTitle : words.length === 2 ? <>{words[0]}<br />{words[1]}</> : words.length === 3 ? <>{words[0]}<br />{words[1]} {words[2]}</> : campaign.title}</h1>
          <span className="cs-divider" aria-hidden="true" />
          {campaign.copy.tagline ? <p className="cs-ribbon">{tagline.length === 2 ? <>{tagline[0]}<br /><b>{tagline[1]}</b></> : campaign.copy.tagline}</p> : null}
          {campaign.copy.headline ? <p className="cs-ribbon cs-lead" data-testid="landing-headline">{leadParts(campaign.copy.headline)}</p> : null}
          {campaign.copy.subhead ? <p className="cs-sub">{campaign.copy.subhead}</p> : null}
        </div>
        <div className="cs-spacer" />
        {!active ? <p className="cs-state" role="status" data-testid="campaign-state">{campaign.state === 'ENDED' && campaign.copy.endedText ? campaign.copy.endedText : msg(campaign.state)}</p> : null}
        <section className="cs-info" aria-label="รายละเอียดกิจกรรม">
          <button type="button" className="cs-btn" disabled={!active} onClick={() => go('terms')}>{campaign.copy.ctaLabel ?? 'ร่วมกิจกรรม'}</button>
          {campaign.state === 'ENDED'
            ? <button type="button" className="cs-btn outline" onClick={() => go('terms')}>ตรวจสอบผลรางวัลเดิม</button>
            : null}
          {period ? (
            <div className="cs-info-row"><IconCalendar /><div><b>ระยะเวลากิจกรรม</b><span>{campaign.copy.periodText ?? period}{campaign.copy.dateNote ? ` (${campaign.copy.dateNote})` : ''}</span></div></div>
          ) : null}
          {campaign.copy.eligibilityNotes?.length ? (
            <ul className="cs-notes" data-testid="eligibility-notes">{campaign.copy.eligibilityNotes.map((n, i) => <li key={i}>{n.split(/\n+/).map((part, k) => <span key={k}>{part}</span>)}</li>)}</ul>
          ) : null}
          {campaign.copy.couponOverview || summary ? (
            <div className="cs-info-row"><IconGift /><div>
              <b>{campaign.copy.couponOverview ?? 'ของรางวัล'}</b>
              {summary ? <span data-testid="reward-summary">{summary}</span> : null}
            </div></div>
          ) : null}
          <button type="button" className="cs-link dark" onClick={() => go('terms')} disabled={!termsOpen}>รายละเอียดและเงื่อนไข</button>
        </section>
        {campaign.copy.disclosure ? <p className="cs-disclosure">{campaign.copy.disclosure}</p> : null}
      </main>
    </Stage>
  );
}

/* ───────────────────────── 02 Terms ───────────────────────── */
export function TermsScreen() {
  const { gateway, go, campaign } = useFlow();
  const [doc, setDoc] = useState<TermsDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false); // never pre-checked
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError(null); setDoc(null); setAccepted(false);
    gateway.terms().then(setDoc).catch((e: GatewayError) => setError(msg(e.code, e.message)));
  }, [gateway]);
  useEffect(load, [load]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!doc || !accepted || busy) return;
    setBusy(true); setError(null);
    try {
      await gateway.acceptTerms(doc.version);
      go('verify');
    } catch (err) {
      const ge = err as GatewayError;
      if (ge.code === 'TERMS_VERSION_MISMATCH') { load(); setError(msg(ge.code)); } else setError(msg(ge.code, ge.message));
    } finally { setBusy(false); }
  }

  return (
    <Stage subdued>
      <main className="cs-screen" data-screen="terms">
        <h1 className="cs-title">เงื่อนไขการเข้าร่วมกิจกรรม</h1>
        <form className="cs-card cs-terms" onSubmit={submit} noValidate>
          {doc ? (
            <>
              {/* Only the legal text scrolls; the consent checkbox and the continue button stay in view. */}
              <div className="cs-terms-body" tabIndex={0} role="region" aria-label="ข้อความเงื่อนไขและประกาศความเป็นส่วนตัว" data-testid="terms-body">
                <h2>กรุณาอ่านและยอมรับเงื่อนไขก่อนเข้าร่วมกิจกรรม</h2>
                {doc.termsText.split(/\n+/).map((line, i) => {
                  // A line that starts with a two-digit number ("01 …") is shown as a numbered condition.
                  const m = /^(\d{2})\s+(.+)$/.exec(line.trim());
                  return m ? <p key={`t${i}`} className="cs-term"><b>{m[1]}</b><span>{m[2]}</span></p> : <p key={`t${i}`}>{line}</p>;
                })}
                <h3>ประกาศความเป็นส่วนตัว</h3>
                {doc.privacyText.split(/\n+/).map((line, i) => <p key={`p${i}`}>{line}</p>)}
                {campaign.hideTermsVersion ? null : <p className="cs-terms-version">ฉบับที่ {doc.version}{campaign.mock ? ' • ข้อความตัวอย่าง ยังไม่ใช่เงื่อนไขจริง' : ''}</p>}
              </div>
              <label className="cs-check">
                <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
                <span>{campaign.copy.termsAcceptLabel ?? 'ฉันได้อ่านและยอมรับเงื่อนไขการเข้าร่วมกิจกรรม'}</span>
              </label>
            </>
          ) : error ? null : <p role="status">กำลังโหลดเงื่อนไข…</p>}
          {error ? <p className="cs-error" role="alert">{error}</p> : null}
          <button type="submit" className="cs-btn" disabled={!doc || !accepted || busy}>{busy ? <Spinner /> : null}{campaign.copy.termsContinueLabel ?? 'ดำเนินการต่อ'}</button>
        </form>
        <button type="button" className="cs-link" onClick={() => go('landing')}>กลับหน้าหลัก</button>
      </main>
    </Stage>
  );
}

/* ───────────────────────── 03 Verify ───────────────────────── */
export function VerifyScreen({ initial }: { initial?: { brandId: string; mobile: string } }) {
  const { gateway, go, campaign, setResultView, resume } = useFlow();
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** true while the shown error is the generic "could not verify" answer: that one comes with the help buttons. */
  const [notFound, setNotFound] = useState(false);
  const [hint, setHint] = useState<{ brandId?: string; mobile?: string }>({});
  const byNickname = campaign.verifyBy === 'NICKNAME';
  const byPhone = campaign.verifyBy === 'PHONE' && !campaign.collectNickname; // the registered mobile is the only field
  const collects = campaign.verifyBy === 'PHONE' && campaign.collectNickname; // nickname is asked and kept, the phone alone decides
  const idLabel = campaign.copy.identifierLabel ?? (byNickname || collects ? 'Nickname' : 'Brand ID');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return; // double-submit guard
    // Uncontrolled inputs: whatever the customer typed is read at submit time, even if typed before hydration.
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    const brandId = byPhone ? '' : String(fd.get('brandId') ?? '');
    const mobile = String(fd.get('mobile') ?? '');
    // Format checks only. Whether the pair matches is decided by the server and reported generically.
    const h: typeof hint = {};
    if (!byPhone && !brandId.trim()) h.brandId = `กรุณากรอก ${idLabel}`;
    if (!normalizeMobile(mobile)) h.mobile = 'กรุณากรอกเบอร์มือถือ 10 หลัก เช่น 08X-XXX-XXXX หรือ +668XXXXXXXX';
    setHint(h); setError(null); setNotFound(false);
    if (h.brandId || h.mobile) return;
    setBusy(true);
    try {
      await gateway.verify(brandId, mobile);
      const me = await gateway.me();
      // Route precedence (server state decides, never the client):
      //  1. a committed draw whose coupon was never tapped → back to that sealed coupon;
      //  2. a revealed result that never reached the screen → recover that same result;
      //  3. chances remaining → gift selection (history stays one tap away);
      //  4. no chance left but earlier draws → latest result / history;
      //  5. otherwise an explicit "no chances" message.
      setResultView('latest');
      const target = resumeState(me);
      if (target !== 'ERROR') resume(target, { replace: true });
      else setError(me.status === 'NO_CHANCES' ? (campaign.copy.alreadyJoinedText ?? msg('NO_CHANCES')) : msg('CAMPAIGN_NOT_ACTIVE'));
    } catch (err) {
      const ge = err as GatewayError;
      if (ge.code === 'TERMS_REQUIRED') { setError(msg('TERMS_REQUIRED')); setTimeout(() => go('terms', { replace: true }), 1200); }
      else { setNotFound(ge.code === 'INVALID_VERIFICATION'); setError(ge.code === 'INVALID_VERIFICATION' && campaign.copy.verifyErrorText ? campaign.copy.verifyErrorText : msg(ge.code, ge.message)); }
    } finally { setBusy(false); }
  }

  return (
    <Stage subdued>
      <main className="cs-screen" data-screen="verify">
        <h1 className="cs-title">ตรวจสอบสิทธิ์<br />เข้าร่วมกิจกรรม</h1>
        <p className="cs-sub">กรอกข้อมูลให้ถูกต้องตามที่ลงทะเบียนไว้<br />เพื่อรับสิทธิ์เปิดกล่องของขวัญ</p>
        <form className="cs-verify-form" onSubmit={submit} method="post" noValidate aria-busy={busy}>
          {byPhone ? null : <div className="cs-card cs-field">
            <IconUser /><label htmlFor="cs-brand">{campaign.copy.identifierLabel ?? (byNickname || collects ? 'Nickname' : 'Brand ID / Customer ID')}</label>
            <input id="cs-brand" name="brandId" type="text" defaultValue={initial?.brandId ?? ''} placeholder={campaign.copy.identifierPlaceholder ?? (byNickname ? 'พิมพ์ให้ตรงตัวพิมพ์เล็ก–ใหญ่' : collects ? 'กรอก Nickname ของคุณ' : 'กรอกรหัสลูกค้า')} maxLength={64}
              autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-invalid={Boolean(hint.brandId)} aria-describedby={hint.brandId ? 'cs-brand-hint' : undefined} />
            {hint.brandId ? <small id="cs-brand-hint">{hint.brandId}</small> : null}
          </div>}
          <div className="cs-card cs-field">
            <IconPhone /><label htmlFor="cs-mobile">เบอร์โทรศัพท์มือถือ (ที่ลงทะเบียนไว้)</label>
            <input id="cs-mobile" name="mobile" type="tel" inputMode="tel" defaultValue={initial?.mobile ?? ''} placeholder="08X-XXX-XXXX" maxLength={20}
              autoComplete="off" aria-invalid={Boolean(hint.mobile)} aria-describedby={hint.mobile ? 'cs-mobile-hint' : undefined} />
            {hint.mobile ? <small id="cs-mobile-hint">{hint.mobile}</small> : null}
          </div>
          {error ? <p className="cs-error" role="alert" data-testid="verify-error">{error.split(/\n+/).map((l, i) => <span key={i} style={{ display: 'block' }}>{l}</span>)}</p> : null}
          <button type="submit" className="cs-btn" disabled={busy || !hydrated}>{busy ? <><Spinner />กำลังตรวจสอบ…</> : 'ตรวจสอบสิทธิ์'}</button>
          {/* One answer for every failed check (wrong pair, wrong case, not a member yet), with a way to get help. */}
          {error && notFound ? (
            <div className="cs-help" data-testid="verify-help">
              {campaign.contactUrl ? <a className="cs-btn secondary" href={campaign.contactUrl} target="_blank" rel="noopener noreferrer" data-testid="verify-contact">{campaign.copy.contactHelpLabel ?? 'ติดต่อแอดมิน'}</a> : null}
              <button type="button" className="cs-btn secondary" data-testid="verify-terms" onClick={() => go('terms')}>อ่านเงื่อนไขอีกครั้ง</button>
            </div>
          ) : null}
        </form>
        <p className="cs-muted cs-privacy"><IconLock />{campaign.copy.privacyHint ?? 'ข้อมูลของคุณใช้เพื่อยืนยันสิทธิ์ในการร่วมกิจกรรมเท่านั้น'}</p>
        <button type="button" className="cs-link" onClick={() => go('terms')}>กลับ</button>
      </main>
    </Stage>
  );
}
