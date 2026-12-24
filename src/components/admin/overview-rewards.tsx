'use client';

import { useState } from 'react';
import { api } from '@/lib/http-gateway';
import { actionTh } from './th';
import { Alert, CampaignLink, Denied, Drawer, fmt, NoCampaign, ReasonForm, StatusTag, Tag, useAdmin, useLoad } from './ui';

/* ───────────────────────── Overview ───────────────────────── */
interface Dash {
  limited: boolean; claims: Record<string, number>;
  eligibleCustomers?: number; totalChances?: number; usedChances?: number; participants?: number; draws?: number; coupons?: number; noReward?: number;
  stockRemainingAvailable?: number; stockRemainingLocked?: number;
  stock?: { id: string; name: string; displayValue: string; stockTotal: number; stockRemaining: number; issued: number; locked: boolean; active: boolean }[];
  trend?: { day: string; draws: number; participants: number }[];
  recentActions?: { action: string; entityType: string; createdAt: string; actor: string }[];
}

const num = (n: number | undefined | null): string => (n === undefined || n === null ? '—' : n.toLocaleString('en-US'));
const pct = (part: number | undefined, whole: number | undefined): number => (part && whole ? Math.min(100, (part / whole) * 100) : 0);
const pctText = (v: number): string => `${v >= 10 || v === 0 ? v.toFixed(0) : v.toFixed(1)}%`;
const dayLabel = (d: string): string => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const ICONS: Record<string, string> = {
  people: 'M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0ZM4 20a8 8 0 0 1 16 0',
  star: 'M12 3l2.6 5.6 6 .8-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6L3.4 9.4l6-.8Z',
  ticket: 'M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4Zm10-2v12',
  gift: 'M4 11h16v9H4Zm-1-4h18v4H3Zm9 0v13M12 7c-1-3-5-3.5-5-1s3 1 5 1Zm0 0c1-3 5-3.5 5-1s-3 1-5 1Z',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4Zm0 0 8 4 8-4m-8 4v8',
};
const Icon = ({ name }: { name: string }) => (
  <span className="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[name]} /></svg></span>
);

export function OverviewPage() {
  const { campaign, base, can } = useAdmin();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const qs = new URLSearchParams();
  if (from) qs.set('from', new Date(`${from}T00:00:00+07:00`).toISOString());
  if (to) qs.set('to', new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000).toISOString());
  const { data, error, loading, reload } = useLoad<Dash>(campaign && can('dashboard.view') ? `${base}/dashboard?${qs}` : null);
  if (!campaign) return <NoCampaign />;
  if (!can('dashboard.view')) return <Denied what="หน้าภาพรวม" />;
  const full = data && !data.limited ? data : null;
  const used = pct(full?.usedChances, full?.totalChances);
  const winShare = pct(full?.coupons, full?.draws);
  const tile = (icon: string, label: string, value: number | undefined, note: string) => (
    <div className="ov-tile" key={label}><Icon name={icon} /><b>{num(value)}</b><strong>{label}</strong><span>{note}</span></div>
  );
  const peak = Math.max(1, ...(data?.trend ?? []).map((t) => t.draws));
  return (
    <div className="ov">
      <section className="ov-hero" data-testid="overview-hero">
        <div className="ov-hero-top">
          <div>
            <h1><span className="ov-eyebrow">ภาพรวม</span>{campaign.title}</h1>
          </div>
          <div className="ad-row">
            <label className="f">การสุ่มตั้งแต่วันที่<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="f">ถึงวันที่<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
            <button type="button" onClick={reload} disabled={loading}>รีเฟรช</button>
          </div>
        </div>
        {full ? (
          <div className="ov-progress">
            <div className="ov-progress-head">
              <b>{num(full.usedChances)}</b><span>สิทธิ์ที่ใช้แล้ว จากทั้งหมด {num(full.totalChances)} สิทธิ์</span><em>{pctText(used)}</em>
            </div>
            <div className="ov-meter" role="img" aria-label={`ใช้สิทธิ์แล้ว ${pctText(used)}`}><i style={{ width: `${used}%` }} /></div>
          </div>
        ) : null}
        <CampaignLink slug={campaign.slug} />
      </section>
      {error ? <Alert kind="bad">{error}</Alert> : null}
      {data && data.limited ? <Alert kind="warn">สิทธิ์ของคุณดูได้แบบจำกัด: เฉพาะจำนวนการรับสิทธิ์</Alert> : null}
      {full ? (
        <div className="ov-tiles">
          {tile('people', 'ลูกค้าที่มีสิทธิ์', full.eligibleCustomers, 'รายชื่อที่เล่นได้ในกิจกรรมนี้')}
          {tile('star', 'ผู้เข้าร่วม', full.participants, 'ลูกค้าที่สุ่มแล้วอย่างน้อย 1 ครั้ง')}
          {tile('ticket', 'สิทธิ์ที่ใช้แล้ว', full.usedChances, `จากทั้งหมด ${num(full.totalChances)} สิทธิ์`)}
          {tile('gift', 'คูปองที่แจกแล้ว', full.coupons, `ไม่ได้รางวัล ${num(full.noReward)} ครั้ง`)}
          {tile('box', 'สต็อกคงเหลือ', full.stockRemainingAvailable, `ล็อก/ปิดใช้งานอยู่ ${num(full.stockRemainingLocked)}`)}
        </div>
      ) : null}
      {data ? (
        <div className="ov-two">
          <div className="ov-card">
            <h2>ผลการสุ่มและการรับสิทธิ์</h2>
            {full ? (
              <>
                <div className="ov-split" role="img" aria-label={`ได้รางวัล ${num(full.coupons)} ครั้ง ไม่ได้รางวัล ${num(full.noReward)} ครั้ง`}>
                  {full.coupons ? <i className="win" style={{ flex: full.coupons }} title={`ได้รางวัล ${num(full.coupons)} ครั้ง`} /> : null}
                  {full.noReward ? <i className="none" style={{ flex: full.noReward }} title={`ไม่ได้รางวัล ${num(full.noReward)} ครั้ง`} /> : null}
                </div>
                <div className="ov-legend">
                  <span className="win">ได้รางวัล <b>{num(full.coupons)}</b> ({pctText(winShare)})</span>
                  <span className="none">ไม่ได้รางวัล <b>{num(full.noReward)}</b> ({pctText(full.draws ? 100 - winShare : 0)})</span>
                </div>
              </>
            ) : null}
            <div className="ov-claims">{['PENDING', 'CLAIMED', 'DELIVERED', 'CANCELLED', 'NOT_APPLICABLE'].map((st) => <span key={st}><StatusTag status={st} /> <b>{num(data.claims[st] ?? 0)}</b></span>)}</div>
          </div>
          {data.trend ? (
            <div className="ov-card">
              <h2>การเข้าร่วมรายวัน</h2>
              {data.trend.length === 0 ? <p className="ad-muted">ไม่มีการสุ่มในช่วงเวลานี้</p> : (
                <>
                  <div className="ov-bars" role="img" aria-label="จำนวนการสุ่มรายวัน">
                    {data.trend.map((t) => (
                      <div className="ov-bar" key={t.day} title={`${t.day}: สุ่ม ${num(t.draws)} ครั้ง, ผู้เข้าร่วม ${num(t.participants)} คน`}>
                        <b>{num(t.draws)}</b><i style={{ height: `${(t.draws / peak) * 100}%` }} />
                      </div>
                    ))}
                  </div>
                  <div className="ov-bar-x" aria-hidden="true">{data.trend.map((t) => <span key={t.day}>{dayLabel(t.day)}</span>)}</div>
                  <p className="ad-muted" style={{ marginTop: 8 }}>จำนวนการสุ่มต่อวัน (เวลา Asia/Bangkok)</p>
                  <details>
                    <summary>ดูเป็นตาราง</summary>
                    <table><thead><tr><th>วันที่</th><th className="num">จำนวนการสุ่ม</th><th className="num">ผู้เข้าร่วม</th></tr></thead>
                      <tbody>{data.trend.map((t) => <tr key={t.day}><td>{t.day}</td><td className="num">{num(t.draws)}</td><td className="num">{num(t.participants)}</td></tr>)}</tbody></table>
                  </details>
                </>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
      {data?.stock ? (
        <div className="ov-card ad-scroll">
          <h2>สต็อกแยกตามรางวัล</h2>
          <table>
            <thead><tr><th>รางวัล</th><th>มูลค่า</th><th>แจกไปแล้ว</th><th className="num">ทั้งหมด</th><th className="num">แจกแล้ว</th><th className="num">คงเหลือ</th><th>สถานะ</th></tr></thead>
            <tbody>{data.stock.map((r) => {
              const p = pct(r.issued, r.stockTotal);
              return (
                <tr key={r.id}><td>{r.name}</td><td className="ov-value">{r.displayValue}</td>
                  <td><div className="ov-stockbar" title={`แจกแล้ว ${num(r.issued)} จาก ${num(r.stockTotal)}`}><span><i style={{ width: `${p}%` }} /></span><em>{pctText(p)}</em></div></td>
                  <td className="num">{num(r.stockTotal)}</td><td className="num">{num(r.issued)}</td><td className="num">{num(r.stockRemaining)}</td>
                  <td>{r.locked ? <Tag kind="warn">ล็อก</Tag> : null} {r.active ? <Tag kind="ok">เปิดใช้งาน</Tag> : <Tag>ปิดใช้งาน</Tag>}</td></tr>
              );
            })}</tbody>
          </table>
        </div>
      ) : null}
      {data?.recentActions ? (
        <div className="ov-card ad-scroll">
          <h2>รายการล่าสุดที่ถูกบันทึก</h2>
          <table><thead><tr><th>เวลา</th><th>ผู้ทำรายการ</th><th>การกระทำ</th><th>ข้อมูลที่เกี่ยวข้อง</th></tr></thead>
            <tbody>{data.recentActions.map((x, i) => <tr key={i}><td>{fmt(x.createdAt)}</td><td>{x.actor}</td><td>{actionTh(x.action)}</td><td>{x.entityType}</td></tr>)}</tbody></table>
        </div>
      ) : null}
    </div>
  );
}

/* ───────────────────────── Rewards ───────────────────────── */
interface Reward { id: string; name: string; displayValue: string; conditions: string; imagePath: string | null; tier: string | null; weight: number; stockTotal: number; stockRemaining: number; issued: number; locked: boolean; active: boolean; visible: boolean; version: number; effectivePercent: number; availableFrom: string | null; availableUntil: string | null; dailyCap: number | null; issuedToday: number; availableNow: boolean }
interface RewardList { rewardMode: string | null; redistribution: string | null; noRewardPercent: number; noRewardWeight: number; configVersion: number; note: string; rewards: Reward[] }
type Draft = Omit<Reward, 'id' | 'stockRemaining' | 'issued' | 'version' | 'effectivePercent' | 'issuedToday' | 'availableNow'>;
const EMPTY: Draft = { name: '', displayValue: '', conditions: '', imagePath: null, tier: null, weight: 0, stockTotal: 0, locked: false, active: false, visible: true, availableFrom: null, availableUntil: null, dailyCap: null };
// Release windows are entered and shown as Asia/Bangkok wall-clock time (UTC+7, no daylight saving).
const toLocalInput = (iso: string | null): string => (iso ? new Date(new Date(iso).getTime() + 7 * 3_600_000).toISOString().slice(0, 16) : '');
const fromLocalInput = (v: string): string | null => (v ? new Date(`${v}:00+07:00`).toISOString() : null);
const windowLabel = (r: { availableFrom: string | null; availableUntil: string | null }): string =>
  !r.availableFrom && !r.availableUntil ? 'ตลอดกิจกรรม' : `${r.availableFrom ? toLocalInput(r.availableFrom).replace('T', ' ') : 'เริ่มกิจกรรม'} → ${r.availableUntil ? toLocalInput(r.availableUntil).replace('T', ' ') : 'จบกิจกรรม'}`;

export function RewardsPage() {
  const { campaign, base, can } = useAdmin();
  const { data, error, reload } = useLoad<RewardList>(campaign && can('rewards.view') ? `${base}/rewards` : null);
  const [editing, setEditing] = useState<Reward | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [wantPct, setWantPct] = useState('');
  if (!campaign) return <NoCampaign />;
  if (!can('rewards.view')) return <Denied what="หน้ารางวัล" />;
  const open = (r: Reward | 'new') => { setWantPct(''); setEditing(r); setDraft(r === 'new' ? EMPTY : { ...r }); };
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  // Live preview of effective odds with the draft applied (same formula as the server: weight ÷ Σ eligible weights).
  const preview = (() => {
    if (!data || !editing) return null;
    const others = data.rewards.filter((r) => editing === 'new' || r.id !== editing.id);
    const eligible = (r: { active: boolean; locked: boolean; weight: number; stock: number }) => r.active && !r.locked && r.weight > 0 && r.stock > 0;
    const issued = editing === 'new' ? 0 : editing.issued;
    const me = { ...draft, stock: draft.stockTotal - issued };
    const total = others.filter((r) => eligible({ ...r, stock: r.stockRemaining })).reduce((n, r) => n + r.weight, 0) + (eligible(me) ? me.weight : 0);
    return total > 0 && eligible(me) ? Math.round((me.weight / total) * 10000) / 100 : 0;
  })();

  // Chance by weight: weight ÷ (weights of every prize that is switched on and has stock + the no-prize weight).
  // Under TO_NO_REWARD this is the chance while the prize is inside its release window and under its daily cap.
  const counts = (r: { active: boolean; locked: boolean; weight: number }, stock: number) => r.active && !r.locked && r.weight > 0 && stock > 0;
  const poolWeight = (skipId: string | null) => (data ? data.rewards.filter((r) => r.id !== skipId && counts(r, r.stockRemaining)).reduce((n, r) => n + r.weight, 0) + data.noRewardWeight : 0);
  const planned = (r: Reward) => { const t = poolWeight(null); return t > 0 && counts(r, r.stockRemaining) ? (r.weight / t) * 100 : 0; };
  const otherWeight = poolWeight(editing && editing !== 'new' ? editing.id : null);
  const draftStock = draft.stockTotal - (editing && editing !== 'new' ? editing.issued : 0);
  const draftPct = counts(draft, draftStock) && otherWeight + draft.weight > 0 ? (draft.weight / (otherWeight + draft.weight)) * 100 : 0;
  const applyPct = (v: string) => {
    setWantPct(v);
    const p = Number(v) / 100;
    if (v.trim() !== '' && Number.isFinite(p) && p > 0 && p < 1 && otherWeight > 0) set('weight', Math.max(1, Math.round((p * otherWeight) / (1 - p))));
  };

  async function save(reason: string) {
    const body = { name: draft.name, displayValue: draft.displayValue, conditions: draft.conditions, imagePath: draft.imagePath || null, tier: draft.tier || null,
      weight: Number(draft.weight), stockTotal: Number(draft.stockTotal), locked: draft.locked, active: draft.active, visible: draft.visible,
      availableFrom: draft.availableFrom, availableUntil: draft.availableUntil, dailyCap: draft.dailyCap ? Number(draft.dailyCap) : null };
    if (editing === 'new') await api(`${base}/rewards`, { method: 'POST', body: { ...body, reason } });
    else if (editing) await api(`${base}/rewards/${editing.id}`, { method: 'PATCH', body: { expectedVersion: editing.version, changes: body, reason } });
    setEditing(null); reload();
  }

  return (
    <>
      <div className="ad-row between"><h1>รางวัล</h1>{can('rewards.edit') ? <button type="button" className="primary" onClick={() => open('new')}>เพิ่มรางวัล</button> : null}</div>
      {error ? <Alert kind="bad">{error}</Alert> : null}
      {data ? (
        <div className="ad-panel ad-scroll">
          <p className="ad-muted">รูปแบบ: <b>{data.rewardMode ?? 'ยังไม่กำหนด'}</b> • การกระจายโอกาสใหม่: <b>{data.redistribution ?? 'ยังไม่กำหนด'}</b> • โอกาสไม่ได้รางวัล: <b>{data.noRewardPercent}%</b> • การตั้งค่าเวอร์ชัน {data.configVersion}</p>
          <p className="ad-muted">“โอกาสตามน้ำหนัก %” คือโอกาสต่อการสุ่ม 1 ครั้งเมื่อรางวัลนั้นอยู่ในช่วงปล่อย แก้ได้โดยกด “แก้ไข” แล้วใส่ “โอกาสที่ต้องการ (%)” หรือแก้น้ำหนักโดยตรง</p>
          <p className="ad-muted">“โอกาสตอนนี้ %” คือโอกาสต่อการสุ่ม 1 ครั้ง คิดจากรางวัลที่สุ่มได้ในขณะนั้น (เปิดใช้งาน ไม่ล็อก น้ำหนักมากกว่า 0 และมีสต็อก) ไม่ใช่การรับประกันผล การล็อกแยกจากการแสดงผล: รางวัลที่ซ่อนไว้ยังสุ่มได้ ส่วนรางวัลที่ล็อก ปิดใช้งาน หรือสต็อกหมดจะสุ่มไม่ได้</p>
          <table>
            <thead><tr><th>รางวัล</th><th>ระดับ</th><th>มูลค่า</th><th className="num">น้ำหนัก</th><th className="num">โอกาสตามน้ำหนัก %</th><th className="num">โอกาสตอนนี้ %</th><th className="num">ทั้งหมด</th><th className="num">แจกแล้ว</th><th className="num">คงเหลือ</th><th>ช่วงปล่อยรางวัล (เวลาไทย)</th><th className="num">วันนี้ / เพดานต่อวัน</th><th>การล็อก</th><th>การใช้งาน</th><th>การแสดงผล</th><th /></tr></thead>
            <tbody>{data.rewards.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td><td>{r.tier ?? '—'}</td><td>{r.displayValue}</td><td className="num">{r.weight}</td><td className="num" data-testid="planned-pct">{planned(r).toFixed(4)}%</td><td className="num">{r.effectivePercent.toFixed(4)}%</td>
                <td className="num">{r.stockTotal}</td><td className="num">{r.issued}</td><td className="num">{r.stockRemaining}</td>
                <td>{windowLabel(r)} {r.availableNow ? null : <Tag kind="warn">ยังไม่ปล่อยตอนนี้</Tag>}</td><td className="num">{r.issuedToday} / {r.dailyCap ?? '—'}</td><td>{r.locked ? <Tag kind="warn">ล็อก</Tag> : <Tag>ไม่ล็อก</Tag>}</td><td>{r.active ? <Tag kind="ok">เปิดใช้งาน</Tag> : <Tag>ปิดใช้งาน</Tag>}</td><td>{r.visible ? 'แสดง' : 'ซ่อน'}</td>
                <td>{can('rewards.edit') ? <button type="button" onClick={() => open(r)}>แก้ไข</button> : null}</td>
              </tr>
            ))}</tbody>
          </table>
          {data.rewards.length === 0 ? <p className="ad-muted">ยังไม่ได้ตั้งค่ารางวัล</p> : null}
        </div>
      ) : null}
      {editing ? (
        <Drawer title={editing === 'new' ? 'เพิ่มรางวัล' : `แก้ไขรางวัล (v${editing.version})`} onClose={() => setEditing(null)}>
          <ReasonForm label="ยืนยันและบันทึก" onSubmit={save} disabled={!draft.name || !draft.displayValue || !draft.conditions}>
            <div className="ad-form">
              <label className="f">ชื่อคูปอง<input value={draft.name} onChange={(e) => set('name', e.target.value)} maxLength={120} required /></label>
              <label className="f">มูลค่าที่แสดง (ข้อความ)<input value={draft.displayValue} onChange={(e) => set('displayValue', e.target.value)} maxLength={60} required /></label>
              <label className="f wide">เงื่อนไข<textarea value={draft.conditions} onChange={(e) => set('conditions', e.target.value)} maxLength={500} required /></label>
              <label className="f">ระดับ<input value={draft.tier ?? ''} onChange={(e) => set('tier', e.target.value)} maxLength={40} /></label>
              <label className="f">รูปภาพ (ตำแหน่ง /themes/… ที่อนุญาต)<input value={draft.imagePath ?? ''} onChange={(e) => set('imagePath', e.target.value)} placeholder="/themes/christmas/coupon-frame.svg" /></label>
              <label className="f">น้ำหนัก (จำนวนเต็ม)<input type="number" min={0} step={1} value={draft.weight} onChange={(e) => set('weight', Number(e.target.value))} /></label>
              <label className="f">โอกาสที่ต้องการ (%) — ระบบคำนวณน้ำหนักให้<input type="number" min={0} max={99} step="any" value={wantPct} onChange={(e) => applyPct(e.target.value)} placeholder={draftPct.toFixed(4)} /></label>
              <p className="ad-muted wide" data-testid="draft-pct">โอกาสหลังบันทึก: <b>{draftPct.toFixed(4)}%</b> ต่อการสุ่ม 1 ครั้ง (น้ำหนัก {draft.weight} จากทั้งหมด {otherWeight + (counts(draft, draftStock) ? draft.weight : 0)}) น้ำหนักเป็นจำนวนเต็ม ค่าที่ได้จึงอาจต่างจากที่ใส่เล็กน้อย และโอกาสของรางวัลอื่นจะขยับตามเล็กน้อย</p>
              <label className="f">สต็อกทั้งหมด{editing !== 'new' ? ` (แจกแล้ว ${editing.issued} ตั้งต่ำกว่านี้ไม่ได้)` : ''}<input type="number" min={editing === 'new' ? 0 : editing.issued} step={1} value={draft.stockTotal} onChange={(e) => set('stockTotal', Number(e.target.value))} /></label>
              <label className="f">เริ่มปล่อยรางวัล (เวลาไทย เว้นว่าง = ตั้งแต่เริ่มกิจกรรม)<input type="datetime-local" value={toLocalInput(draft.availableFrom)} onChange={(e) => set('availableFrom', fromLocalInput(e.target.value))} /></label>
              <label className="f">หยุดปล่อยรางวัล (เวลาไทย เว้นว่าง = จนจบกิจกรรม)<input type="datetime-local" value={toLocalInput(draft.availableUntil)} onChange={(e) => set('availableUntil', fromLocalInput(e.target.value))} /></label>
              <label className="f">เพดานจำนวนที่แจกได้ต่อวัน (เว้นว่าง = ไม่จำกัด)<input type="number" min={1} step={1} value={draft.dailyCap ?? ''} onChange={(e) => set('dailyCap', e.target.value === '' ? null : Number(e.target.value))} /></label>
              <label className="ad-row"><input type="checkbox" checked={draft.active} onChange={(e) => set('active', e.target.checked)} />เปิดใช้งาน</label>
              <label className="ad-row"><input type="checkbox" checked={draft.locked} onChange={(e) => set('locked', e.target.checked)} />ล็อก (ไม่นำไปสุ่ม)</label>
              <label className="ad-row"><input type="checkbox" checked={draft.visible} onChange={(e) => set('visible', e.target.checked)} />แสดงในหน้าแรก</label>
            </div>
            <Alert kind="warn">{data?.redistribution === 'TO_NO_REWARD' ? <>โหมด TO_NO_REWARD: โอกาสของรางวัลนี้คือ น้ำหนัก ÷ (น้ำหนักรางวัลทั้งหมดที่เปิดใช้งาน + น้ำหนักไม่ได้รางวัล) และเป็น 0 นอกช่วงปล่อยรางวัลหรือเมื่อครบเพดานของวัน</> : <>โอกาสจริงหลังการแก้ไขนี้: <b>{preview?.toFixed(2)}%</b> ต่อการสุ่ม 1 ครั้ง</>} (ไม่ใช่การรับประกันผล) การแก้ไขมีผลกับการสุ่มครั้งถัดไปทันที</Alert>
          </ReasonForm>
        </Drawer>
      ) : null}
    </>
  );
}
