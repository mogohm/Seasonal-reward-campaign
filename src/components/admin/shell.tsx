'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '@/lib/http-gateway';
import { useHydrated } from '@/lib/use-hydrated';
import { AdminProvider, Alert, errText, StatusTag, type AdminMe } from './ui';

const NAV: [string, string, string | null][] = [
  ['/admin', 'ภาพรวม', 'dashboard.view'],
  ['/admin/customers', 'ลูกค้าและการนำเข้า', 'customers.view'],
  ['/admin/rewards', 'รางวัล', 'rewards.view'],
  ['/admin/winners', 'ผู้ได้รับรางวัลและการรับสิทธิ์', 'winners.view'],
  ['/admin/settings', 'ตั้งค่า', 'settings.view'],
  ['/admin/access', 'ผู้ใช้และประวัติการตรวจสอบ', 'audit.viewOwn'],
];
const KEY = 'srw:admin:campaign';

export function AdminShell({ me, children }: { me: AdminMe; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(me.campaigns[0]?.id ?? null);
  useEffect(() => {
    const saved = localStorage.getItem(KEY);
    if (saved && me.campaigns.some((c) => c.id === saved)) setSelected(saved);
  }, [me.campaigns]);
  const campaign = me.campaigns.find((c) => c.id === selected) ?? null;
  const state = useMemo(() => ({
    me, campaign, can: (p: string) => campaign?.permissions.includes(p) ?? false, base: campaign ? `/api/v1/admin/campaigns/${campaign.id}` : '',
  }), [me, campaign]);

  async function logout() {
    await api('/api/v1/admin/auth/logout', { method: 'POST' }).catch(() => {});
    router.replace('/admin/login');
    router.refresh();
  }

  return (
    <AdminProvider value={state}>
      <div className="ad">
        <nav className="ad-side" aria-label="ระบบหลังบ้าน">
          <div className="brand">Seasonal Reward<br />ระบบหลังบ้าน</div>
          {NAV.filter(([, , p]) => !p || state.can(p)).map(([href, label]) => (
            <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}>{label}</Link>
          ))}
          <div className="foot">
            <span>{me.displayName ?? me.subject}<br /><span style={{ opacity: 0.75 }}>{campaign?.roles.join(' + ') ?? 'ไม่มีสิทธิ์'}</span></span>
            <button type="button" onClick={() => void logout()}>ออกจากระบบ</button>
          </div>
        </nav>
        <div className="ad-main">
          <div className="ad-top">
            <label className="ad-row" style={{ gap: 8 }}><span className="ad-muted">แคมเปญ</span>
              <select value={selected ?? ''} onChange={(e) => { setSelected(e.target.value); localStorage.setItem(KEY, e.target.value); }} aria-label="แคมเปญ">
                {me.campaigns.length === 0 ? <option value="">— ไม่มี —</option> : null}
                {me.campaigns.map((c) => <option key={c.id} value={c.id}>{c.title} ({c.slug})</option>)}
              </select>
            </label>
            {campaign ? <StatusTag status={campaign.status} /> : null}
            <span style={{ marginLeft: 'auto' }} className={`ad-env ${me.environment}`}>ENV: {me.environment.toUpperCase()}</span>
          </div>
          <main className="ad-content">{children}</main>
        </div>
      </div>
    </AdminProvider>
  );
}

export function LoginForm() {
  const router = useRouter();
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    setBusy(true); setError(null);
    try {
      await api('/api/v1/admin/auth/login', { method: 'POST', body: { subject: String(fd.get('subject') ?? ''), password: String(fd.get('password') ?? '') } });
      router.replace('/admin');
      router.refresh();
    } catch (err) { setError(errText(err)); } finally { setBusy(false); }
  }
  return (
    <div className="ad ad-login">
      <form onSubmit={submit} method="post">
        <h1>เข้าสู่ระบบหลังบ้าน</h1>
        <label className="f">บัญชีผู้ใช้<input name="subject" autoComplete="username" required /></label>
        <label className="f">รหัสผ่าน<input name="password" type="password" autoComplete="current-password" required /></label>
        {error ? <Alert kind="bad">{error}</Alert> : null}
        <button type="submit" className="primary" disabled={busy || !hydrated}>{busy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}</button>
        <p className="ad-muted">สำหรับเจ้าหน้าที่ที่ได้รับอนุญาตเท่านั้น ระบบบันทึกทุกการทำรายการ</p>
      </form>
    </div>
  );
}
