'use client';

import { useState, type FormEvent } from 'react';
import { api } from '@/lib/http-gateway';
import { Alert, Denied, Drawer, fmt, NoCampaign, ReasonForm, StatusTag, Tabs, useAdmin, useLoad } from './ui';
import { actionTh, ROLE_TH, statusTh } from './th';

/* ───────────────────────── Winners & Claims ───────────────────────── */
interface Winner { reference: string; brandId: string; mobile: string; nickname: string | null; outcome: string; claimStatus: string; rewardName: string | null; displayValue: string | null; chanceNo: number; createdAt: string }
interface WinnerDetail { masked: boolean; reference: string; brandId: string; mobile: string; nickname: string | null; outcome: string; claimStatus: string; reward: { name: string; displayValue: string; conditions: string } | null; termsVersion: string | null;
  chanceNo: number; createdAt: string; version: number; allowedTransitions: string[]; history: { from: string; to: string; reason: string; at: string; actor: string }[] }

interface SheetStatus { enabled: boolean; configured: boolean; pending: number; sent: number; failedAttempts: number; lastError: string | null; lastSentAt: string | null }

/** Copy of every draw in the marketing collection sheet: how many rows went out, how many wait, and a "send now" button. */
function SheetSyncPanel() {
  const { base } = useAdmin();
  const { data, error, reload } = useLoad<SheetStatus>(`${base}/sheet-sync`);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'bad'; text: string } | null>(null);
  async function send() {
    setBusy(true); setNote(null);
    try {
      const r = await api<{ configured: boolean; sent: number; failed: number }>(`${base}/sheet-sync`, { method: 'POST', body: {} });
      setNote(!r.configured ? { kind: 'bad', text: 'ยังไม่ได้ตั้งค่าที่อยู่ของชีตบนเซิร์ฟเวอร์ จึงยังไม่มีการส่งข้อมูล' }
        : r.failed ? { kind: 'bad', text: `ส่งไม่สำเร็จ ${r.failed} แถว (ส่งแล้ว ${r.sent} แถว) แถวที่ค้างยังอยู่ในคิว ลองใหม่ได้` }
          : { kind: 'ok', text: r.sent ? `ส่งลงชีตแล้ว ${r.sent} แถว` : 'ไม่มีแถวค้างส่ง' });
      reload();
    } catch (e) { setNote({ kind: 'bad', text: (e as Error).message }); }
    finally { setBusy(false); }
  }
  return (
    <div className="ad-panel" data-testid="sheet-sync">
      <h2>ส่งข้อมูลการสุ่มลงชีตการตลาด</h2>
      {error ? <Alert kind="bad">{error}</Alert> : null}
      {data ? (
        <>
          {!data.enabled ? <p className="ad-muted">แคมเปญนี้ยังไม่ได้เปิดการส่งข้อมูลลงชีต</p>
            : !data.configured ? <Alert kind="bad">ยังไม่ได้ตั้งค่าที่อยู่ของชีตบนเซิร์ฟเวอร์ (SHEET_WEBHOOK_URL) ข้อมูลการสุ่มถูกเก็บในระบบและรอส่ง ยังไม่มีข้อมูลออกนอกระบบ</Alert> : null}
          <p>รอส่ง <b data-testid="sheet-pending">{data.pending}</b> แถว • ส่งแล้ว <b data-testid="sheet-sent">{data.sent}</b> แถว{data.lastSentAt ? <> • ส่งล่าสุด {fmt(data.lastSentAt)}</> : null}</p>
          {data.failedAttempts ? <Alert kind="bad">มี {data.failedAttempts} แถวที่เคยส่งไม่สำเร็จ ({data.lastError ?? 'ไม่ทราบสาเหตุ'}) แถวเหล่านี้ยังอยู่ในคิว</Alert> : null}
          {note ? <Alert kind={note.kind}>{note.text}</Alert> : null}
          <div className="ad-row">
            <button type="button" className="primary" disabled={busy || !data.enabled || data.pending === 0} onClick={() => void send()}>{busy ? 'กำลังส่ง…' : 'ส่งแถวที่ค้างลงชีตตอนนี้'}</button>
            <span className="ad-muted">ระบบส่งให้เองหลังการสุ่มทุกครั้ง ปุ่มนี้ใช้เมื่อมีแถวค้าง ข้อมูลต้นทางอยู่ในระบบเสมอ และดาวน์โหลดเป็น CSV สำรองได้จากปุ่มด้านบน</span>
          </div>
        </>
      ) : null}
    </div>
  );
}

export function WinnersPage() {
  const { campaign, base, can } = useAdmin();
  const [form, setForm] = useState({ q: '', status: '', rewardId: '' });
  const [filters, setFilters] = useState(form);
  const [cursor, setCursor] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
  const listQs = new URLSearchParams(qs);
  if (cursor) listQs.set('cursor', cursor);
  const ok = Boolean(campaign && can('winners.view'));
  const { data, error, reload } = useLoad<{ items: Winner[]; nextCursor: string | null; canSeeDetailPii: boolean }>(ok ? `${base}/winners?${listQs}` : null);
  const rewards = useLoad<{ rewards: { id: string; name: string; displayValue: string }[] }>(ok && can('rewards.view') ? `${base}/rewards` : null);
  if (!campaign) return <NoCampaign />;
  if (!can('winners.view')) return <Denied what="หน้าผู้ได้รับรางวัล" />;
  return (
    <>
      <h1>ผู้ได้รับรางวัลและการรับสิทธิ์</h1>
      <div className="ad-panel">
        <form className="ad-row" onSubmit={(e: FormEvent) => { e.preventDefault(); setCursor(null); setFilters({ ...form, q: form.q.trim() }); }}>
          <label className="f" style={{ flex: '1 1 240px' }}>เลขอ้างอิง (Reference ID), Brand ID หรือเบอร์มือถือ (ต้องตรงทั้งหมด)<input value={form.q} onChange={(e) => setForm({ ...form, q: e.target.value })} maxLength={80} /></label>
          <label className="f">สถานะการรับสิทธิ์<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="">ทั้งหมด</option>{['PENDING', 'CLAIMED', 'DELIVERED', 'CANCELLED', 'NOT_APPLICABLE'].map((s) => <option key={s} value={s}>{statusTh(s)}</option>)}</select></label>
          {rewards.data ? <label className="f">รางวัล<select value={form.rewardId} onChange={(e) => setForm({ ...form, rewardId: e.target.value })}><option value="">ทั้งหมด</option>{rewards.data.rewards.map((r) => <option key={r.id} value={r.id}>{r.name} {r.displayValue}</option>)}</select></label> : null}
          <button type="submit" className="primary">ค้นหา</button>
        </form>
        <p className="ad-muted">ภาพหน้าจอไม่ใช่หลักฐานการได้รับรางวัล ให้เปิดข้อมูลจากเลขอ้างอิงในระบบและเทียบกับสิ่งที่ลูกค้าแสดงทุกครั้งก่อนมอบคูปอง</p>
        {error ? <Alert kind="bad">{error}</Alert> : null}
        <div className="ad-scroll">
          <table>
            <thead><tr><th>เลขอ้างอิง</th><th>Brand ID</th><th>เบอร์มือถือ</th><th>Nickname</th><th>ผล</th><th>การรับสิทธิ์</th><th>เวลาที่สุ่ม</th></tr></thead>
            <tbody>{data?.items.map((w) => (
              <tr key={w.reference} className="click" tabIndex={0} onClick={() => setOpen(w.reference)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(w.reference); }}>
                <td>{w.reference}</td><td>{w.brandId}</td><td>{w.mobile}</td><td data-testid="winner-nickname">{w.nickname ?? '—'}</td><td>{w.outcome === 'COUPON' ? `${w.rewardName} ${w.displayValue}` : 'ไม่ได้รางวัล'}</td><td><StatusTag status={w.claimStatus} /></td><td>{fmt(w.createdAt)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {data && data.items.length === 0 ? <p className="ad-muted">ไม่พบรายการที่ตรงกัน</p> : null}
        <div className="ad-row between" style={{ marginTop: 10 }}>
          <div className="ad-row">
            {can('export.pii') ? (
              <>
                <a className="btn" href={`${base}/winners/export?format=xlsx&${qs}`}>ส่งออก Excel</a>
                <a className="btn" href={`${base}/winners/export?format=csv&${qs}`}>ส่งออก CSV</a>
                <a className="btn" href={`${base}/winners/export?format=xlsx&layout=sheet&${qs}`} title="วันที่เวลาที่สุ่มได้ / Brand ID / Phone no. / Nick name N8 / รายละเอียดรางวัล (บาท)">ส่งออกตามรูปแบบชีตการตลาด</a>
                <a className="btn" href={`${base}/winners/export?format=csv&layout=sheet&${qs}`} title="ไฟล์ CSV สำรองของทุกการสุ่ม ใช้คอลัมน์เดียวกับชีตการตลาด">ดาวน์โหลด CSV สำรอง</a>
                <span className="ad-muted">ไฟล์ส่งออกมีข้อมูลส่วนบุคคลแบบเต็ม และระบบบันทึกการส่งออกทุกครั้ง</span>
              </>
            ) : <span className="ad-muted">การส่งออกต้องได้รับสิทธิ์ EXPORTER เพิ่มเติม</span>}
          </div>
          <div className="ad-row">
            {cursor ? <button type="button" onClick={() => setCursor(null)}>หน้าแรก</button> : null}
            {data?.nextCursor ? <button type="button" onClick={() => setCursor(data.nextCursor)}>หน้าถัดไป</button> : null}
          </div>
        </div>
      </div>
      {can('export.pii') ? <SheetSyncPanel /> : null}
      {open ? <WinnerDrawer reference={open} onClose={() => setOpen(null)} onChanged={reload} /> : null}
    </>
  );
}

function WinnerDrawer({ reference, onClose, onChanged }: { reference: string; onClose: () => void; onChanged: () => void }) {
  const { base } = useAdmin();
  const { data, error, reload } = useLoad<WinnerDetail>(`${base}/winners/${encodeURIComponent(reference)}`);
  const [target, setTarget] = useState('');
  const next = target || data?.allowedTransitions[0] || '';
  return (
    <Drawer title="ตรวจสอบผู้ได้รับรางวัลจากข้อมูลในระบบ" onClose={onClose}>
      {error ? <Alert kind="bad">{error}</Alert> : null}
      {data ? (
        <>
          {data.masked ? <Alert kind="warn">ข้อมูลระบุตัวตนถูกปิดบังตามสิทธิ์ของคุณ</Alert> : <Alert kind="ok">แสดงข้อมูลระบุตัวตนเต็มเพื่อการตรวจสอบ ระบบบันทึกการเปิดดูนี้</Alert>}
          <dl className="ad-dl">
            <dt>เลขอ้างอิง</dt><dd><b>{data.reference}</b></dd><dt>Brand ID</dt><dd>{data.brandId}</dd><dt>เบอร์มือถือที่ลงทะเบียน</dt><dd>{data.mobile}</dd><dt>Nickname</dt><dd>{data.nickname ?? '—'}</dd>
            <dt>ผล</dt><dd>{data.reward ? `${data.reward.name} — ${data.reward.displayValue}` : 'ไม่ได้รางวัล'}</dd>
            {data.reward ? <><dt>เงื่อนไข</dt><dd>{data.reward.conditions}</dd></> : null}
            <dt>เวลาที่สุ่ม</dt><dd>{fmt(data.createdAt)} (สิทธิ์ครั้งที่ {data.chanceNo}, เงื่อนไขเวอร์ชัน {data.termsVersion ?? '—'})</dd><dt>สถานะการรับสิทธิ์</dt><dd><StatusTag status={data.claimStatus} /></dd>
          </dl>
          <h3>ลำดับเหตุการณ์</h3>
          {data.history.length === 0 ? <p className="ad-muted">ยังไม่มีการทำรายการรับสิทธิ์</p> : (
            <table><thead><tr><th>เวลา</th><th>เจ้าหน้าที่</th><th>การเปลี่ยนแปลง</th><th>หมายเหตุ</th></tr></thead>
              <tbody>{data.history.map((h, i) => <tr key={i}><td>{fmt(h.at)}</td><td>{h.actor}</td><td>{statusTh(h.from)} → {statusTh(h.to)}</td><td>{h.reason}</td></tr>)}</tbody></table>
          )}
          {data.allowedTransitions.length ? (
            <>
              <h3>อัปเดตการรับสิทธิ์</h3>
              <ReasonForm label={`ยืนยัน: เปลี่ยนเป็น ${statusTh(next)}`} danger={next === 'CANCELLED'} onSubmit={async (reason) => {
                await api(`${base}/winners/${encodeURIComponent(reference)}/claim`, { method: 'PATCH', body: { status: next, expectedVersion: data.version, reason } });
                setTarget(''); reload(); onChanged();
              }}>
                <label className="f">สถานะใหม่<select value={next} onChange={(e) => setTarget(e.target.value)}>{data.allowedTransitions.map((t) => <option key={t} value={t}>{statusTh(t)}</option>)}</select></label>
                {next === 'CANCELLED' ? <Alert kind="warn">การยกเลิกจะไม่คืนสต็อกและไม่คืนสิทธิ์ให้ลูกค้า และไม่สามารถย้อนกลับได้</Alert> : null}
              </ReasonForm>
            </>
          ) : <p className="ad-muted">ไม่มีรายการที่ทำได้สำหรับสิทธิ์ของคุณหรือสถานะนี้</p>}
        </>
      ) : null}
    </Drawer>
  );
}

/* ───────────────────────── Users & Audit ───────────────────────── */
const ROLES = ['OWNER', 'OPERATION', 'CS', 'AUDITOR', 'EXPORTER'] as const;
const ACCESS_TABS = [['audit', 'ประวัติการตรวจสอบ'], ['users', 'ผู้ดูแลและสิทธิ์']] as const;

export function AccessPage() {
  const { campaign, can } = useAdmin();
  const [tab, setTab] = useState<'audit' | 'users'>('audit');
  if (!campaign) return <NoCampaign />;
  if (!can('audit.viewOwn')) return <Denied what="ประวัติการตรวจสอบ" />;
  return (
    <>
      <h1>ผู้ใช้และประวัติการตรวจสอบ</h1>
      <Tabs tabs={can('grants.manage') ? ACCESS_TABS : ACCESS_TABS.slice(0, 1)} value={tab} onChange={setTab} />
      {tab === 'audit' ? <AuditLog /> : <Users />}
    </>
  );
}

function AuditLog() {
  const { base } = useAdmin();
  const [form, setForm] = useState({ action: '', actor: '' });
  const [filters, setFilters] = useState(form);
  const [cursor, setCursor] = useState<string | null>(null);
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
  if (cursor) qs.set('cursor', cursor);
  const { data, error } = useLoad<{ scope: string; nextCursor: string | null; items: { id: string; action: string; entityType: string; entityId: string | null; changes: unknown; reason: string | null; createdAt: string; actor: string; roles: string | null; member: { mobile: string; brandId: string; nickname: string | null } | null }[]; memberMasked?: boolean }>(`${base}/audit?${qs}`);
  const outcome = (a: { action: string; changes: unknown }): string | null => {
    if (a.action !== 'DRAW_COMMITTED' || !a.changes || typeof a.changes !== 'object') return null;
    const o = (a.changes as { outcome?: unknown }).outcome;
    return o === 'COUPON' ? 'ได้รางวัล' : o === 'NO_REWARD' ? 'ไม่ได้รางวัล' : null;
  };
  return (
    <div className="ad-panel">
      <form className="ad-row" onSubmit={(e: FormEvent) => { e.preventDefault(); setCursor(null); setFilters({ action: form.action.trim(), actor: form.actor.trim() }); }}>
        <label className="f">รหัสการกระทำ (ต้องตรงทั้งหมด)<input value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value })} placeholder="เช่น REWARD_UPDATED" /></label>
        <label className="f">บัญชีผู้ทำรายการ<input value={form.actor} onChange={(e) => setForm({ ...form, actor: e.target.value })} /></label>
        <button type="submit" className="primary">กรอง</button>
      </form>
      <p className="ad-muted">{data?.scope === 'all' ? 'แสดงทุกรายการของแคมเปญนี้' : 'แสดงเฉพาะรายการของคุณ'} คอลัมน์ “ลูกค้า” บอกว่ารายการนั้นเป็นของใคร {data?.memberMasked ? '(ปิดบังบางส่วนตามสิทธิ์ของคุณ)' : '(แสดงเต็มตามสิทธิ์ของคุณ)'} ตัวประวัติเองไม่เก็บเบอร์หรือ ID ไว้ รายการไม่สามารถแก้ไขหรือลบได้</p>
      {error ? <Alert kind="bad">{error}</Alert> : null}
      <div className="ad-scroll">
        <table>
          <thead><tr><th>เวลา</th><th>ผู้ทำรายการ (สิทธิ์)</th><th>การกระทำ</th><th>ลูกค้า</th><th>ข้อมูลที่เกี่ยวข้อง</th><th>เหตุผล</th><th>การเปลี่ยนแปลง (ปิดบังข้อมูลแล้ว)</th></tr></thead>
          <tbody>{data?.items.map((a) => (
            <tr key={a.id}><td style={{ whiteSpace: 'nowrap' }}>{fmt(a.createdAt)}</td><td>{a.actor}{a.roles ? ` (${a.roles})` : ''}</td><td><b>{actionTh(a.action)}</b>{outcome(a) ? <> — {outcome(a)}</> : null}<br /><span className="ad-muted">{a.action}</span></td><td data-testid="audit-member" style={{ whiteSpace: 'nowrap' }}>{a.member ? <>{a.member.mobile}{a.member.nickname ? <><br />{a.member.nickname}</> : null}<br /><span className="ad-muted">ID {a.member.brandId}</span></> : '—'}</td><td>{a.entityType}{a.entityId ? `: ${a.entityId}` : ''}</td><td>{a.reason ?? '—'}</td><td><pre>{JSON.stringify(a.changes)}</pre></td></tr>
          ))}</tbody>
        </table>
      </div>
      <div className="ad-row end" style={{ marginTop: 10 }}>
        {cursor ? <button type="button" onClick={() => setCursor(null)}>ล่าสุด</button> : null}
        {data?.nextCursor ? <button type="button" onClick={() => setCursor(data.nextCursor)}>เก่ากว่า</button> : null}
      </div>
    </div>
  );
}

function Users() {
  const { base } = useAdmin();
  const { data, error, reload } = useLoad<{ admins: { id: string; subject: string; displayName: string | null; active: boolean; roles: string[] }[] }>(`${base}/access`);
  const [f, setF] = useState<{ subject: string; displayName: string; password: string; roles: string[]; active: boolean }>({ subject: '', displayName: '', password: '', roles: [], active: true });
  const toggle = (r: string) => setF((x) => ({ ...x, roles: x.roles.includes(r) ? x.roles.filter((y) => y !== r) : [...x.roles, r] }));
  return (
    <>
      <div className="ad-panel ad-scroll">
        {error ? <Alert kind="bad">{error}</Alert> : null}
        <table>
          <thead><tr><th>บัญชี</th><th>ชื่อ</th><th>สิทธิ์ในแคมเปญนี้</th><th>สถานะ</th><th /></tr></thead>
          <tbody>{data?.admins.map((a) => (
            <tr key={a.id}><td>{a.subject}</td><td>{a.displayName ?? '—'}</td><td>{a.roles.join(' + ')}</td><td><StatusTag status={a.active ? 'ACTIVE' : 'BLOCKED'} /></td>
              <td><button type="button" onClick={() => setF({ subject: a.subject, displayName: a.displayName ?? '', password: '', roles: a.roles, active: a.active })}>แก้ไข</button></td></tr>
          ))}</tbody>
        </table>
      </div>
      <div className="ad-panel">
        <h2>ให้สิทธิ์หรือเปลี่ยนสิทธิ์</h2>
        <p className="ad-muted">ให้สิทธิ์เท่าที่จำเป็นต่องานเท่านั้น EXPORTER เป็นสิทธิ์เสริม ใช้ได้เมื่อมีสิทธิ์ที่ดูผู้ได้รับรางวัลได้อยู่แล้ว หากไม่เลือกสิทธิ์ใดเลย บัญชีนั้นจะเข้าแคมเปญนี้ไม่ได้</p>
        <ReasonForm label="ยืนยันการเปลี่ยนสิทธิ์" disabled={!f.subject} onSubmit={async (reason) => {
          await api(`${base}/access`, { method: 'POST', body: { subject: f.subject, displayName: f.displayName || null, password: f.password || null, roles: f.roles, active: f.active, reason } });
          setF({ subject: '', displayName: '', password: '', roles: [], active: true }); reload();
        }}>
          <div className="ad-form">
            <label className="f">บัญชี (อีเมล / ชื่อเข้าสู่ระบบ)<input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} autoComplete="off" /></label>
            <label className="f">ชื่อที่แสดง<input value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></label>
            <label className="f">รหัสผ่าน (บัญชีใหม่หรือรีเซ็ต อย่างน้อย 12 ตัวอักษร)<input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" /></label>
            <label className="ad-row"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />เปิดใช้งานบัญชี</label>
            <fieldset className="wide" style={{ border: '1px solid var(--line)', borderRadius: 9 }}>
              <legend>สิทธิ์</legend>
              <div className="ad-row">{ROLES.map((r) => <label key={r} className="ad-row"><input type="checkbox" checked={f.roles.includes(r)} onChange={() => toggle(r)} />{r} <span className="ad-muted">({ROLE_TH[r]})</span></label>)}</div>
            </fieldset>
          </div>
        </ReasonForm>
      </div>
    </>
  );
}
