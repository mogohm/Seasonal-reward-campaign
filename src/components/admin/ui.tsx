'use client';

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '@/lib/http-gateway';
import type { GatewayError } from '@/lib/types';
import { campaignBasePath } from '@/lib/short-links';
import { errorTh, statusTh } from './th';

export interface AdminCampaign { id: string; slug: string; title: string; status: string; roles: string[]; permissions: string[] }
export interface AdminMe { subject: string; displayName: string | null; platformAdmin: boolean; environment: string; campaigns: AdminCampaign[] }
interface AdminState { me: AdminMe; campaign: AdminCampaign | null; can: (p: string) => boolean; base: string }

const Ctx = createContext<AdminState | null>(null);
export const AdminProvider = Ctx.Provider;
export function useAdmin(): AdminState {
  const v = useContext(Ctx);
  if (!v) throw new Error('AdminProvider missing');
  return v;
}

export const errText = (e: unknown): string => {
  const g = e as GatewayError & { details?: unknown };
  const d = g?.details as { missing?: string[] } | { path: string; message: string }[] | undefined;
  let extra = '';
  if (Array.isArray(d)) extra = ` (${d.map((x) => `${x.path}: ${x.message}`).join('; ')})`;
  else if (d && Array.isArray(d.missing)) extra = ` ยังขาด: ${d.missing.join(', ')}`;
  return `${errorTh(g?.code, g?.message)}${extra}`;
};

/** GET with reload. Data is never cached: admin views can contain PII. */
export function useLoad<T>(path: string | null, deps: unknown[] = []): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) { setData(null); return; }
    let alive = true;
    setLoading(true); setError(null);
    api<T>(path).then((d) => { if (alive) setData(d); }).catch((e) => { if (alive) { setError(errText(e)); setData(null); } }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);
  return { data, error, loading, reload: useCallback(() => setTick((t) => t + 1), []) };
}

export function Tag({ kind = 'neutral', children }: { kind?: 'ok' | 'warn' | 'bad' | 'neutral'; children: ReactNode }) {
  return <span className={`ad-tag ${kind}`}>{children}</span>;
}
const STATUS_KIND: Record<string, 'ok' | 'warn' | 'bad' | 'neutral'> = {
  ACTIVE: 'ok', DELIVERED: 'ok', CLAIMED: 'ok', COMMITTED: 'ok', IMPORTED: 'ok', ELIGIBLE: 'ok', NEW: 'ok',
  PENDING: 'warn', PREVIEW: 'warn', DRAFT: 'warn', PAUSED: 'warn', MAINTENANCE: 'warn', CONFLICT: 'warn', DUPLICATE: 'neutral', UNCHANGED: 'neutral',
  CANCELLED: 'bad', INVALID: 'bad', BLOCKED: 'bad', ENDED: 'neutral', EXPIRED: 'neutral', REJECTED: 'bad', NOT_APPLICABLE: 'neutral',
};
export const StatusTag = ({ status }: { status: string }) => <Tag kind={STATUS_KIND[status] ?? 'neutral'}>{statusTh(status)}</Tag>;

export function Alert({ kind, children }: { kind: 'ok' | 'bad' | 'warn'; children: ReactNode }) {
  return <div className={`ad-alert ${kind}`} role={kind === 'bad' ? 'alert' : 'status'}>{children}</div>;
}

/** The customer link of a campaign (full address of this site) with a copy button. */
export function CampaignLink({ slug }: { slug: string }) {
  const [origin, setOrigin] = useState('');
  const [note, setNote] = useState('');
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { setOrigin(window.location.origin); }, []);
  const url = `${origin}${campaignBasePath(slug)}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setNote('คัดลอกแล้ว'); }
    catch { box.current?.select(); setNote('คัดลอกอัตโนมัติไม่ได้ — เลือกข้อความไว้ให้แล้ว กด Ctrl+C'); }
    setTimeout(() => setNote(''), 4000);
  };
  return (
    <div className="ad-row" data-testid="campaign-link">
      <label className="f" style={{ flex: '1 1 320px' }}>ลิงก์กิจกรรมสำหรับลูกค้า<input ref={box} value={url} readOnly onFocus={(e) => e.currentTarget.select()} /></label>
      <button type="button" onClick={copy} disabled={!origin}>คัดลอกลิงก์</button>
      <span className="ad-muted" role="status">{note}</span>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: readonly (readonly [T, string])[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="ad-tabs" role="tablist">
      {tabs.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)}>{label}</button>)}
    </div>
  );
}

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="ad-drawer-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ad-drawer" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={ref}>
        <div className="ad-row between"><h2 id={id} style={{ margin: 0 }}>{title}</h2><button type="button" onClick={onClose}>ปิด</button></div>
        {children}
      </div>
    </div>
  );
}

/** Every mutation is confirmed and carries a mandatory reason that is written to the audit log. */
export function ReasonForm({ label, danger, disabled, onSubmit, children }: { label: string; danger?: boolean; disabled?: boolean; onSubmit: (reason: string) => Promise<void>; children?: ReactNode }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try { await onSubmit(reason.trim()); setReason(''); } catch (err) { setError(errText(err)); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'grid', gap: 10 }}>
      {children}
      <label className="f">เหตุผล (จำเป็น ระบบบันทึกลงประวัติการตรวจสอบ)
        <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={500} required />
      </label>
      {error ? <Alert kind="bad">{error}</Alert> : null}
      <div className="ad-row end">{!busy && !disabled && reason.trim().length < 3 ? <span className="ad-muted" data-testid="reason-hint">กรอก “เหตุผล” ด้านบนก่อน จึงจะกดยืนยันได้</span> : null}<button type="submit" className={danger ? 'danger' : 'primary'} disabled={busy || disabled || reason.trim().length < 3}>{busy ? 'กำลังบันทึก…' : label}</button></div>
    </form>
  );
}

export const fmt = (iso: string | null | undefined): string =>
  iso ? new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : '—';

export function NoCampaign() {
  return <div className="ad-panel"><p>บัญชีของคุณยังไม่ได้รับมอบหมายแคมเปญ หรือยังไม่ได้เลือกแคมเปญ</p></div>;
}
export function Denied({ what }: { what: string }) {
  return <div className="ad-panel"><Alert kind="warn">สิทธิ์ของคุณไม่ครอบคลุมการเข้าถึง{what}</Alert></div>;
}
