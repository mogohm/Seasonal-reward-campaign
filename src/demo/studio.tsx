'use client';

// INTERNAL DEMO ONLY — presenter studio around the shared customer screens (DEMO_FORCED_OUTCOME).
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { FlowProvider, type Step } from '@/components/campaign/flow';
import { LandingScreen, TermsScreen, VerifyScreen } from '@/components/campaign/screens-entry';
import { CouponScreen, GiftsScreen, OpeningScreen, ResultScreen } from '@/components/campaign/screens-draw';
import type { PublicState } from '@/lib/types';
import { useHydrated } from '@/lib/use-hydrated';
import type { ThemeManifest } from '@/themes/registry';
import { createDemoGateway, DEFAULT_CONTROLS, DEMO_CUSTOMERS, DEMO_REWARDS, demoCampaign, SIMULATION_LABEL, type DemoControls } from './mock-gateway';
import './demo.css';

const post = (url: string, body?: unknown) => fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify(body ?? {}) });

export function DemoLogin({ configured }: { configured: boolean }) {
  const hydrated = useHydrated();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const code = String(new FormData(e.currentTarget as HTMLFormElement).get('code') ?? '');
    setBusy(true); setError(null);
    try {
      const r = await post('/api/demo/login', { code });
      if (r.ok) { window.location.reload(); return; }
      setError(r.status === 429 ? 'Too many attempts. Wait a minute and try again.' : 'Access denied.');
    } catch { setError('Network error.'); } finally { setBusy(false); }
  }
  return (
    <main className="demo-login">
      <form onSubmit={submit} method="post">
        <h1>Internal demo</h1>
        <p>Simulation environment for authorised staff. No real customers, rewards or entitlements.</p>
        {configured ? (
          <>
            <label>Access code<input name="code" type="password" autoComplete="off" required /></label>
            {error ? <p role="alert" className="demo-error">{error}</p> : null}
            <button type="submit" disabled={busy || !hydrated}>{busy ? 'Checking…' : 'Enter demo'}</button>
          </>
        ) : <p role="alert" className="demo-error">Demo access is not configured (DEMO_AUTH_SECRET / DEMO_ACCESS_CODE). Access is closed.</p>}
      </form>
    </main>
  );
}

const STATES: PublicState[] = ['ACTIVE', 'COMING_SOON', 'ENDED', 'MAINTENANCE'];

export function DemoStudio({ theme }: { theme: ThemeManifest }) {
  const [controls, setControls] = useState<DemoControls>(DEFAULT_CONTROLS);
  const [customer, setCustomer] = useState(0);
  const [step, setStep] = useState<Step>('landing');
  const [run, setRun] = useState(0);
  const [capture, setCapture] = useState(false);
  // A new gateway per run = full reset of the fake store. Controls are pushed in after each change and read at draw time.
  const [store, setStore] = useState(() => createDemoGateway(DEFAULT_CONTROLS));
  useEffect(() => { store.setControls(controls); }, [store, controls]);
  const gateway = store.gateway;
  const campaign = useMemo(() => demoCampaign(controls.state, theme.giftCount), [controls.state, theme.giftCount]);
  const go = useCallback((s: Step) => setStep(s), []);
  const reset = () => { setStore(createDemoGateway(controls)); setRun((n) => n + 1); setStep('landing'); };
  const c = DEMO_CUSTOMERS[customer] ?? DEMO_CUSTOMERS[0];

  // Esc brings the controls back after capture mode. The watermark is not affected by capture mode.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCapture(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="demo" data-capture={capture}>
      {capture ? (
        <button type="button" className="demo-show" onClick={() => setCapture(false)} aria-label="Show demo controls">Show controls</button>
      ) : (
        <aside className="demo-panel" aria-label="Demo controls">
          <h1>Demo Studio <span>internal only</span></h1>
          <p className="demo-note">Everything on this page is simulated in this browser tab. No database, no real allocation. The simulation watermark stays on every screen, including capture mode.</p>

          <label>Mock customer
            <select value={customer} onChange={(e) => setCustomer(Number(e.target.value))} data-testid="demo-customer">
              {DEMO_CUSTOMERS.map((x, i) => <option key={x.brandId} value={i}>{x.label}</option>)}
            </select>
          </label>
          <dl className="demo-creds">
            <dt>Mock Brand ID</dt><dd data-testid="demo-brand-id">{c.brandId}</dd>
            <dt>Mock mobile</dt><dd data-testid="demo-mobile">{c.mobile}</dd>
          </dl>

          <label>Result to show (forced outcome)
            <select value={controls.forced} onChange={(e) => setControls({ ...controls, forced: e.target.value })} data-testid="demo-forced">
              <option value="RANDOM">Random by mock weights</option>
              {DEMO_REWARDS.map((r) => <option key={r.id} value={r.id}>{r.name} — {r.displayValue}</option>)}
              <option value="NO_REWARD">No reward</option>
            </select>
          </label>
          <label>Chances for the mock customer
            <input type="number" min={0} max={5} value={controls.chances} onChange={(e) => setControls({ ...controls, chances: Math.min(5, Math.max(0, Number(e.target.value) || 0)) })} data-testid="demo-chances" />
          </label>
          <label>Campaign state
            <select value={controls.state} onChange={(e) => setControls({ ...controls, state: e.target.value as PublicState })} data-testid="demo-state">
              {STATES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>

          <div className="demo-actions">
            <button type="button" onClick={reset} data-testid="demo-reset">Reset &amp; replay</button>
            <button type="button" onClick={() => setCapture(true)} data-testid="demo-capture">Hide controls (capture)</button>
            <button type="button" className="ghost" onClick={() => { void post('/api/demo/logout').finally(() => window.location.reload()); }}>Sign out</button>
          </div>
          <p className="demo-note">Screen: <b>{step}</b>. Press Esc to bring the controls back.</p>
        </aside>
      )}
      <div className="demo-stage" key={run}>
        <FlowProvider campaign={campaign} theme={theme} gateway={gateway} go={go} simulationLabel={SIMULATION_LABEL}>
          {step === 'landing' ? <LandingScreen /> : null}
          {step === 'terms' ? <TermsScreen /> : null}
          {step === 'verify' ? <VerifyScreen key={c.brandId} initial={{ brandId: c.brandId, mobile: c.mobile }} /> : null}
          {step === 'gifts' ? <GiftsScreen /> : null}
          {step === 'opening' ? <OpeningScreen /> : null}
          {step === 'coupon' ? <CouponScreen /> : null}
          {step === 'result' ? <ResultScreen /> : null}
        </FlowProvider>
      </div>
    </div>
  );
}
