'use client';

import { useState } from 'react';
import { api } from '@/lib/http-gateway';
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
  const kpi = (label: string, value: number | undefined, note?: string) => (
    <div className="ad-kpi" key={label}><b>{value ?? '—'}</b><span>{label}{note ? <><br />{note}</> : null}</span></div>
  );
  return (
    <>
      <div className="ad-row between">
        <h1>ภาพรวม</h1>
        <div className="ad-row">
          <label className="f">การสุ่มตั้งแต่วันที่<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="f">ถึงวันที่<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <button type="button" onClick={reload} disabled={loading}>รีเฟรช</button>
        </div>
      </div>
      <div className="ad-panel"><CampaignLink slug={campaign.slug} /></div>
      {error ? <Alert kind="bad">{error}</Alert> : null}
      {data && data.limited ? <Alert kind="warn">สิทธิ์ของคุณดูได้แบบจำกัด: เฉพาะจำนวนการรับสิทธิ์</Alert> : null}
      {data && !data.limited ? (
        <div className="ad-grid">
          {kpi('ลูกค้าที่มีสิทธิ์', data.eligibleCustomers)}
          {kpi('ผู้เข้าร่วม', data.participants, 'จำนวนลูกค้าที่สุ่มแล้วอย่างน้อย 1 ครั้ง')}
          {kpi('สิทธิ์ที่ใช้แล้ว', data.usedChances, `จากทั้งหมด ${data.totalChances} สิทธิ์`)}
          {kpi('คูปองที่แจกแล้ว', data.coupons, `ไม่ได้รางวัล ${data.noReward} ครั้ง`)}
          {kpi('สต็อกคงเหลือ', data.stockRemainingAvailable, `ล็อก/ปิดใช้งานอยู่ ${data.stockRemainingLocked}`)}
        </div>
      ) : null}
      {data ? (
        <div className="ad-panel">
          <h2>การรับสิทธิ์</h2>
          <div className="ad-row">{['PENDING', 'CLAIMED', 'DELIVERED', 'CANCELLED', 'NOT_APPLICABLE'].map((s) => <span key={s}><StatusTag status={s} /> <b>{data.claims[s] ?? 0}</b></span>)}</div>
        </div>
      ) : null}
      {data?.stock ? (
        <div className="ad-panel ad-scroll">
          <h2>สต็อกแยกตามรางวัล</h2>
          <table>
            <thead><tr><th>รางวัล</th><th>มูลค่า</th><th className="num">ทั้งหมด</th><th className="num">แจกแล้ว</th><th className="num">คงเหลือ</th><th>สถานะ</th></tr></thead>
            <tbody>{data.stock.map((r) => (
              <tr key={r.id}><td>{r.name}</td><td>{r.displayValue}</td><td className="num">{r.stockTotal}</td><td className="num">{r.issued}</td><td className="num">{r.stockRemaining}</td>
                <td>{r.locked ? <Tag kind="warn">ล็อก</Tag> : null} {r.active ? <Tag kind="ok">เปิดใช้งาน</Tag> : <Tag>ปิดใช้งาน</Tag>}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : null}
      {data?.trend ? (
        <div className="ad-panel ad-scroll">
          <h2>การเข้าร่วมรายวัน (เวลา Asia/Bangkok)</h2>
          {data.trend.length === 0 ? <p className="ad-muted">ไม่มีการสุ่มในช่วงเวลานี้</p> : (
            <table><thead><tr><th>วันที่</th><th className="num">จำนวนการสุ่ม</th><th className="num">ผู้เข้าร่วม</th></tr></thead>
              <tbody>{data.trend.map((t) => <tr key={t.day}><td>{t.day}</td><td className="num">{t.draws}</td><td className="num">{t.participants}</td></tr>)}</tbody></table>
          )}
        </div>
      ) : null}
      {data?.recentActions ? (
        <div className="ad-panel ad-scroll">
          <h2>รายการล่าสุดที่ถูกบันทึก</h2>
          <table><thead><tr><th>เวลา</th><th>ผู้ทำรายการ</th><th>การกระทำ</th><th>ข้อมูลที่เกี่ยวข้อง</th></tr></thead>
            <tbody>{data.recentActions.map((a, i) => <tr key={i}><td>{fmt(a.createdAt)}</td><td>{a.actor}</td><td>{a.action}</td><td>{a.entityType}</td></tr>)}</tbody></table>
        </div>
      ) : null}
    </>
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
