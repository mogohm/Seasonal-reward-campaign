'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/http-gateway';
import { campaignBasePath } from '@/lib/short-links';
import { Alert, Denied, fmt, NoCampaign, ReasonForm, StatusTag, Tabs, Tag, useAdmin, useLoad } from './ui';
import { detailTh, readinessTh, statusTh } from './th';

interface Approval { approver: string; date: string; evidence: string; approvedValue?: string }
interface Config {
  mock?: boolean; copy?: Record<string, string | null> | null; brandLogo?: string | null; defaultChances?: number | null; giftCount?: number | null; referencePrefix?: string | null; csUrl?: string | null;
  claimPolicy?: string | null; importPolicy?: { sameMobileMultipleIds: 'CONFLICT' | 'ALLOW'; allowZeroChances: boolean; note?: string } | null; securityPolicy?: string | null; peakConcurrency?: number | null;
  retentionPolicy?: string | null; rewardConfigApproval?: Approval | null; uatApproval?: Approval | null; approvalEvidence?: string | null; decisions?: Record<string, Approval | null>;
}
interface Settings {
  id: string; slug: string; title: string; themeKey: string; status: string; startAt: string | null; endAtExclusive: string | null; currentTermsVersion: string | null;
  rewardMode: string | null; redistribution: string | null; noRewardWeight: number | null; configVersion: number; approvedAt: string | null; approvedBy: string | null; config: Config;
  terms: { version: string; termsText: string; privacyText: string; publishedAt: string }[]; themes: string[]; environment: string;
  readiness: { ready: boolean; items: { key: string; label: string; ok: boolean; detail?: string }[] };
}

const TABS = [['general', 'ทั่วไป'], ['theme', 'ธีม'], ['terms', 'เงื่อนไขและความเป็นส่วนตัว'], ['draw', 'สิทธิ์และการสุ่ม'], ['cs', 'CS และนโยบาย'], ['readiness', 'ความพร้อมและสถานะ']] as const;
const DECISIONS: [string, string][] = [
  ['D01', 'จำนวนสิทธิ์ต่อคนและนโยบายการปรับสิทธิ์ (ผู้บริหาร)'], ['D02', 'ได้คูปองทุกครั้ง หรือมีผล “ไม่ได้รางวัล” (ผู้บริหาร)'], ['D03', 'รางวัลจริง มูลค่า สต็อก น้ำหนัก งบประมาณ (ผู้บริหาร)'],
  ['D04', 'การกระจายโอกาสใหม่เมื่อรางวัลถูกล็อก / สต็อกหมด (ผู้บริหาร)'], ['D05', 'ไฟล์ Excel ตัวอย่าง หัวคอลัมน์ ลำดับความสำคัญของแหล่งข้อมูล ขนาดไฟล์ (ฝ่ายปฏิบัติการ)'], ['D06', 'ความไม่ซ้ำของ ID เบอร์เดียวกันหลาย ID และข้อมูลซ้ำ (ฝ่ายปฏิบัติการ)'],
  ['D07', 'โลโก้ CI ชื่อ/ข้อความ ภาพคูปอง วันที่ ข้อความเปิดเผย (การตลาด)'], ['D08', 'ลิงก์ CS ขั้นตอนตรวจสอบตัวตน กำหนดเวลารับ/กติกายกเลิก (CS)'], ['D09', 'เทคโนโลยี การ deploy ปริมาณสูงสุด OTP / การยืนยันที่เข้มขึ้น TTL และ rate limit (Dev/Security)'],
  ['D10', 'เงื่อนไขฉบับสุดท้าย ประกาศความเป็นส่วนตัว การเก็บรักษาข้อมูล เกณฑ์ UAT การอนุมัติเปิดตัว (เจ้าของ/กฎหมาย/QA)'],
];
// datetime-local <-> ISO in Asia/Bangkok (UTC+7, no DST). Stored as UTC.
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 16) : '');
const fromLocal = (v: string) => (v ? new Date(`${v}:00+07:00`).toISOString() : null);

export function SettingsPage() {
  const { campaign, base, can } = useAdmin();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('general');
  const { data: s, error, reload } = useLoad<Settings>(campaign && can('settings.view') ? `${base}/settings` : null);
  const [d, setD] = useState<Settings | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => { setD(s ? structuredClone(s) : null); }, [s]);
  if (!campaign) return <NoCampaign />;
  if (!can('settings.view')) return <Denied what="หน้าตั้งค่า" />;
  if (error) return <Alert kind="bad">{error}</Alert>;
  if (!s || !d) return <p className="ad-muted">กำลังโหลด…</p>;

  const canEdit = can('settings.publish') || (can('settings.editDraft') && s.status === 'DRAFT');
  const cfg = (patch: Partial<Config>) => setD({ ...d, config: { ...d.config, ...patch } });
  const copy = (k: string, v: string) => cfg({ copy: { ...(d.config.copy ?? {}), [k]: v || null } });
  async function save(changes: Record<string, unknown>, reason: string) {
    setSaved(null);
    await api(`${base}/settings`, { method: 'PATCH', body: { expectedVersion: s!.configVersion, changes, reason } });
    setSaved('บันทึกแล้ว'); reload();
  }
  const text = (label: string, value: string | null | undefined, on: (v: string) => void, opts: { area?: boolean; wide?: boolean; placeholder?: string } = {}) => (
    <label className={`f${opts.wide || opts.area ? ' wide' : ''}`}>{label}
      {opts.area ? <textarea value={value ?? ''} onChange={(e) => on(e.target.value)} disabled={!canEdit} /> : <input value={value ?? ''} onChange={(e) => on(e.target.value)} disabled={!canEdit} placeholder={opts.placeholder} />}
    </label>
  );
  const approvalEditor = (label: string, value: Approval | null | undefined, on: (a: Approval | null) => void) => {
    const a = value ?? { approver: '', date: '', evidence: '' };
    const upd = (p: Partial<Approval>) => { const n = { ...a, ...p }; on(n.approver || n.date || n.evidence ? n : null); };
    return (
      <fieldset className="wide" style={{ border: '1px solid var(--line)', borderRadius: 9 }} key={label}>
        <legend>{label} {value ? <Tag kind="ok">บันทึกแล้ว</Tag> : <Tag kind="warn">รออนุมัติ</Tag>}</legend>
        <div className="ad-form">
          <label className="f">ผู้อนุมัติ<input value={a.approver} onChange={(e) => upd({ approver: e.target.value })} disabled={!canEdit} /></label>
          <label className="f">วันที่<input value={a.date} onChange={(e) => upd({ date: e.target.value })} disabled={!canEdit} placeholder="YYYY-MM-DD" /></label>
          <label className="f">หลักฐาน (ลิงก์ / เลขที่เอกสาร)<input value={a.evidence} onChange={(e) => upd({ evidence: e.target.value })} disabled={!canEdit} /></label>
        </div>
      </fieldset>
    );
  };
  const complete = (a: Approval | null | undefined) => (a && a.approver.trim() && a.date.trim() && a.evidence.trim() ? a : null);

  return (
    <>
      <div className="ad-row between"><h1>ตั้งค่า</h1><span className="ad-muted">การตั้งค่าเวอร์ชัน {s.configVersion} • <StatusTag status={s.status} /> {s.config.mock ? <Tag kind="warn">ค่าจำลอง (MOCK)</Tag> : null}</span></div>
      {!canEdit ? <Alert kind="warn">สิทธิ์ของคุณดูได้อย่างเดียว{s.status !== 'DRAFT' ? ' (แคมเปญไม่ใช่ฉบับร่างแล้ว — เฉพาะเจ้าของแคมเปญเท่านั้นที่แก้ไขได้)' : ''}</Alert> : null}
      {saved ? <Alert kind="ok">{saved}</Alert> : null}
      <Tabs tabs={TABS} value={tab} onChange={(t) => { setTab(t); setSaved(null); }} />

      {tab === 'general' ? (
        <div className="ad-panel">
          <ReasonForm label="บันทึกการตั้งค่าทั่วไป" disabled={!canEdit} onSubmit={(r) => save({ title: d.title, startAt: d.startAt, endAtExclusive: d.endAtExclusive, config: { copy: d.config.copy ?? null } }, r)}>
            <div className="ad-form">
              {text('ชื่อแคมเปญ', d.title, (v) => setD({ ...d, title: v }))}
              <label className="f">ลิงก์สำหรับลูกค้า<input value={campaignBasePath(s.slug)} readOnly /></label>
              <label className="f">เริ่ม (เวลา Asia/Bangkok)<input type="datetime-local" value={toLocal(d.startAt)} onChange={(e) => setD({ ...d, startAt: fromLocal(e.target.value) })} disabled={!canEdit} /></label>
              <label className="f">สิ้นสุด ไม่รวมเวลานั้น (เวลา Asia/Bangkok)<input type="datetime-local" value={toLocal(d.endAtExclusive)} onChange={(e) => setD({ ...d, endAtExclusive: fromLocal(e.target.value) })} disabled={!canEdit} /></label>
              {text('บรรทัดเล็กเหนือชื่อแคมเปญ', d.config.copy?.eyebrow, (v) => copy('eyebrow', v), { wide: true })}
              {text('ข้อความโปรย', d.config.copy?.tagline, (v) => copy('tagline', v), { wide: true })}
              {text('หัวข้อรอง', d.config.copy?.subhead, (v) => copy('subhead', v), { wide: true })}
              {text('ข้อความสรุปคูปอง', d.config.copy?.couponOverview, (v) => copy('couponOverview', v), { wide: true })}
              {text('หมายเหตุวันที่ (ไม่บังคับ)', d.config.copy?.dateNote, (v) => copy('dateNote', v))}
              {text('ข้อความเปิดเผยเชิงส่งเสริมการขาย', d.config.copy?.disclosure, (v) => copy('disclosure', v), { wide: true })}
            </div>
            <p className="ad-muted">วันที่ถูกเก็บเป็น UTC และแสดงให้ลูกค้าเป็นเวลา Asia/Bangkok ข้อความแสดงเป็นข้อความธรรมดา (ไม่รองรับ HTML)</p>
          </ReasonForm>
        </div>
      ) : null}

      {tab === 'theme' ? (
        <div className="ad-panel">
          <ReasonForm label="บันทึกการตั้งค่าธีม" disabled={!canEdit} onSubmit={(r) => save({ themeKey: d.themeKey, config: { brandLogo: d.config.brandLogo || null, giftCount: d.config.giftCount ?? null } }, r)}>
            <div className="ad-form">
              <label className="f">ชุดธีม<select value={d.themeKey} onChange={(e) => setD({ ...d, themeKey: e.target.value })} disabled={!canEdit}>{s.themes.map((t) => <option key={t}>{t}</option>)}</select></label>
              {text('โลโก้แบรนด์ (ตำแหน่ง /themes/… ที่อนุญาต)', d.config.brandLogo, (v) => cfg({ brandLogo: v }), { placeholder: '/themes/christmas/brand-placeholder.svg' })}
              <label className="f">จำนวนกล่องของขวัญ (5–7, เว้นว่าง = ค่าเริ่มต้นของธีม)<input type="number" min={5} max={7} value={d.config.giftCount ?? ''} onChange={(e) => cfg({ giftCount: e.target.value ? Number(e.target.value) : null })} disabled={!canEdit} /></label>
            </div>
            <p className="ad-muted">แต่ละเทศกาลคือชุดธีม 1 ชุด (ค่าสี/ตัวอักษร และไฟล์ภาพใน public/themes) ธีมใหม่เพิ่มโดยนักพัฒนาผ่าน config/theme.*.json — เฟส 1 ยังไม่มีเครื่องมือออกแบบบนหน้าจอ</p>
          </ReasonForm>
        </div>
      ) : null}

      {tab === 'terms' ? <TermsTab s={s} canEdit={canEdit} onSaved={reload} save={save} /> : null}

      {tab === 'draw' ? (
        <div className="ad-panel">
          <ReasonForm label="บันทึกการตั้งค่าสิทธิ์และการสุ่ม" disabled={!canEdit} onSubmit={(r) => save({ rewardMode: d.rewardMode || null, redistribution: d.redistribution || null, noRewardWeight: d.rewardMode === 'ALLOW_NO_REWARD' ? d.noRewardWeight : null,
            config: { defaultChances: d.config.defaultChances ?? null, importPolicy: d.config.importPolicy ?? null, referencePrefix: d.config.referencePrefix || null, rewardConfigApproval: complete(d.config.rewardConfigApproval) } }, r)}>
            <div className="ad-form">
              <label className="f">จำนวนสิทธิ์เริ่มต้นต่อคน เมื่อไฟล์ไม่มีคอลัมน์จำนวนสิทธิ์ (D01)<input type="number" min={0} max={1000} value={d.config.defaultChances ?? ''} onChange={(e) => cfg({ defaultChances: e.target.value === '' ? null : Number(e.target.value) })} disabled={!canEdit} /></label>
              <label className="f">รูปแบบการแจกรางวัล (D02)<select value={d.rewardMode ?? ''} onChange={(e) => setD({ ...d, rewardMode: e.target.value || null })} disabled={!canEdit}><option value="">— ยังไม่ตัดสินใจ —</option><option value="GUARANTEED">GUARANTEED — สุ่มทุกครั้งได้คูปอง</option><option value="ALLOW_NO_REWARD">ALLOW_NO_REWARD — มีผล “ไม่ได้คูปอง” อย่างชัดเจน</option></select></label>
              {d.rewardMode === 'ALLOW_NO_REWARD' ? <label className="f">น้ำหนักของผลไม่ได้รางวัล (จำนวนเต็ม ใช้สเกลเดียวกับน้ำหนักรางวัล)<input type="number" min={1} value={d.noRewardWeight ?? ''} onChange={(e) => setD({ ...d, noRewardWeight: e.target.value ? Number(e.target.value) : null })} disabled={!canEdit} /></label> : null}
              <label className="f">เมื่อรางวัลถูกล็อกหรือสต็อกหมด (D04)<select value={d.redistribution ?? ''} onChange={(e) => setD({ ...d, redistribution: e.target.value || null })} disabled={!canEdit}><option value="">— ยังไม่ตัดสินใจ —</option><option value="RENORMALIZE">RENORMALIZE — รางวัลที่เหลือแบ่งโอกาสกันตามน้ำหนัก</option><option value="TO_NO_REWARD">TO_NO_REWARD — โอกาสของรางวัลที่ยังไม่ปล่อย/หมด ไปรวมกับ “ไม่ได้รางวัล” (อัตราของรางวัลอื่นไม่เปลี่ยน)</option></select></label>
              <label className="f">เบอร์มือถือเดียวกันในหลาย Brand ID (D06)<select value={d.config.importPolicy?.sameMobileMultipleIds ?? ''} disabled={!canEdit}
                onChange={(e) => cfg({ importPolicy: e.target.value ? { sameMobileMultipleIds: e.target.value as 'CONFLICT', allowZeroChances: d.config.importPolicy?.allowZeroChances ?? false } : null })}>
                <option value="">— ยังไม่ตัดสินใจ —</option><option value="CONFLICT">CONFLICT — ส่งตรวจสอบ</option><option value="ALLOW">ALLOW — อนุญาต</option></select></label>
              <label className="ad-row"><input type="checkbox" checked={d.config.importPolicy?.allowZeroChances ?? false} disabled={!canEdit || !d.config.importPolicy}
                onChange={(e) => cfg({ importPolicy: { ...d.config.importPolicy!, allowZeroChances: e.target.checked } })} />อนุญาตให้นำเข้าจำนวนสิทธิ์เป็น 0</label>
              {text('คำนำหน้าเลขอ้างอิง (ตัวพิมพ์ใหญ่/ตัวเลข 2–6 ตัว)', d.config.referencePrefix, (v) => cfg({ referencePrefix: v.toUpperCase() }))}
              {approvalEditor('การอนุมัติการตั้งค่ารางวัล (D03)', d.config.rewardConfigApproval, (a) => cfg({ rewardConfigApproval: a }))}
            </div>
            <p className="ad-muted">หากไม่มีรางวัลที่สุ่มได้ ระบบจะหยุดการสุ่มและลูกค้ายังคงมีสิทธิ์อยู่ ส่วนตัวรางวัลจัดการได้ที่เมนูรางวัล</p>
          </ReasonForm>
        </div>
      ) : null}

      {tab === 'cs' ? (
        <div className="ad-panel">
          <ReasonForm label="บันทึกการตั้งค่า CS และนโยบาย" disabled={!canEdit} onSubmit={(r) => save({ config: { csUrl: d.config.csUrl || null, claimPolicy: d.config.claimPolicy || null, securityPolicy: d.config.securityPolicy || null,
            retentionPolicy: d.config.retentionPolicy || null, peakConcurrency: d.config.peakConcurrency ?? null, copy: d.config.copy ?? null } }, r)}>
            <div className="ad-form">
              {text('ลิงก์ CS อย่างเป็นทางการ (https, D08)', d.config.csUrl, (v) => cfg({ csUrl: v }), { wide: true, placeholder: 'https://…' })}
              {text('คำแนะนำการบันทึกภาพ / การรับรางวัล ที่แสดงในหน้าผล', d.config.copy?.claimInstruction, (v) => copy('claimInstruction', v), { wide: true })}
              {text('ข้อความแจ้งในหน้าผล (บรรทัดที่สอง)', d.config.copy?.resultNotice, (v) => copy('resultNotice', v), { wide: true })}
              {text('นโยบายการรับรางวัล / สรุป SOP ของ CS', d.config.claimPolicy, (v) => cfg({ claimPolicy: v }), { area: true })}
              {text('ข้อตัดสินใจด้านความปลอดภัย (ระดับการยืนยันตัวตน, OTP, อายุเซสชัน, rate limit — D09)', d.config.securityPolicy, (v) => cfg({ securityPolicy: v }), { area: true })}
              {text('นโยบายการเก็บรักษาข้อมูล', d.config.retentionPolicy, (v) => cfg({ retentionPolicy: v }), { area: true })}
              <label className="f">จำนวนผู้ใช้พร้อมกันสูงสุดที่อนุมัติ<input type="number" min={1} value={d.config.peakConcurrency ?? ''} onChange={(e) => cfg({ peakConcurrency: e.target.value ? Number(e.target.value) : null })} disabled={!canEdit} /></label>
            </div>
          </ReasonForm>
        </div>
      ) : null}

      {tab === 'readiness' ? (
        <>
          <div className="ad-panel">
            <h2>ทะเบียนข้อตัดสินใจและการอนุมัติ</h2>
            <ReasonForm label="บันทึกการอนุมัติ" disabled={!can('settings.publish')} onSubmit={(r) => save({ config: { decisions: Object.fromEntries(DECISIONS.map(([k]) => [k, complete(d.config.decisions?.[k])])), uatApproval: complete(d.config.uatApproval), approvalEvidence: d.config.approvalEvidence || null, mock: d.config.mock ?? false } }, r)}>
              <div className="ad-form">
                {DECISIONS.map(([k, label]) => approvalEditor(`${k} — ${label}`, d.config.decisions?.[k], (a) => cfg({ decisions: { ...(d.config.decisions ?? {}), [k]: a } })))}
                {approvalEditor('การลงนามรับรอง UAT', d.config.uatApproval, (a) => cfg({ uatApproval: a }))}
                {text('หลักฐานการอนุมัติเปิดตัว', d.config.approvalEvidence, (v) => cfg({ approvalEvidence: v }), { wide: true })}
                <label className="ad-row wide"><input type="checkbox" checked={d.config.mock ?? false} onChange={(e) => cfg({ mock: e.target.checked })} disabled={!can('settings.publish')} />แคมเปญนี้ใช้ค่าจำลอง (MOCK) ที่ยังไม่อนุมัติ — ตราบที่ยังติ๊กช่องนี้ จะเปิดใช้งานหรือแสดงบน production ไม่ได้</label>
              </div>
            </ReasonForm>
          </div>
          <div className="ad-panel">
            <h2>ความพร้อมในการเปิดใช้งาน (ตรวจสอบที่เซิร์ฟเวอร์)</h2>
            {s.readiness.ready ? <Alert kind="ok">การตั้งค่าที่ต้องได้รับอนุมัติครบถ้วนแล้วสำหรับ environment “{s.environment}”</Alert> : <Alert kind="bad">ยังเปิดใช้งานไม่ได้ ขาดอีก {s.readiness.items.filter((i) => !i.ok).length} รายการ</Alert>}
            <table>
              <thead><tr><th>ข้อกำหนด</th><th>สถานะ</th></tr></thead>
              <tbody>{s.readiness.items.map((i) => <tr key={i.key}><td>{readinessTh(i.key, i.label)}{i.detail ? <span className="ad-muted"> — {detailTh(i.detail)}</span> : null}</td><td>{i.ok ? <Tag kind="ok">ครบ</Tag> : <Tag kind="bad">ยังขาด</Tag>}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="ad-panel">
            <h2>สถานะแคมเปญ</h2>
            <p>ปัจจุบัน: <StatusTag status={s.status} />{s.approvedBy ? <span className="ad-muted"> • เปิดใช้งานล่าสุดโดย {s.approvedBy} เมื่อ {fmt(s.approvedAt)}</span> : null}</p>
            {can('settings.publish') ? <StatusForm s={s} save={save} /> : <p className="ad-muted">เฉพาะเจ้าของแคมเปญเท่านั้นที่เปลี่ยนสถานะแคมเปญได้</p>}
          </div>
        </>
      ) : null}
    </>
  );
}

function StatusForm({ s, save }: { s: Settings; save: (changes: Record<string, unknown>, reason: string) => Promise<void> }) {
  const [next, setNext] = useState(s.status);
  return (
    <ReasonForm label={`ยืนยันสถานะ: ${statusTh(next)}`} danger={next === 'ACTIVE'} disabled={next === s.status || (next === 'ACTIVE' && !s.readiness.ready)} onSubmit={(r) => save({ status: next }, r)}>
      <label className="f">สถานะใหม่
        <select value={next} onChange={(e) => setNext(e.target.value)}>{['DRAFT', 'ACTIVE', 'PAUSED', 'MAINTENANCE', 'ENDED'].map((x) => <option key={x} value={x}>{statusTh(x)}</option>)}</select>
      </label>
      {next === 'ACTIVE' && !s.readiness.ready ? <Alert kind="bad">ยังเปิดใช้งานไม่ได้จนกว่ารายการความพร้อมจะครบทุกข้อ เซิร์ฟเวอร์จะปฏิเสธการเปิดใช้งานเสมอ ไม่ว่าหน้าจอนี้จะแสดงอย่างไร</Alert> : null}
      {next === 'ACTIVE' && s.readiness.ready ? <Alert kind="warn">เมื่อเปิดใช้งาน ลูกค้าจะสุ่มรับรางวัลจริงจากสต็อกที่ตั้งค่าไว้</Alert> : null}
      {next === 'PAUSED' || next === 'MAINTENANCE' ? <Alert kind="warn">ลูกค้าจะเห็นประกาศปิดปรับปรุงและสุ่มใหม่ไม่ได้ ผลที่ยืนยันแล้วยังคงอยู่</Alert> : null}
    </ReasonForm>
  );
}

function TermsTab({ s, canEdit, onSaved, save }: { s: Settings; canEdit: boolean; onSaved: () => void; save: (changes: Record<string, unknown>, reason: string) => Promise<void> }) {
  const { base } = useAdmin();
  const [f, setF] = useState({ version: '', termsText: '', privacyText: '' });
  const [current, setCurrent] = useState(s.currentTermsVersion ?? '');
  return (
    <>
      <div className="ad-panel">
        <h2>เวอร์ชันปัจจุบันที่แสดงให้ลูกค้า</h2>
        <ReasonForm label="กำหนดเป็นเวอร์ชันปัจจุบัน" disabled={!canEdit || !current || current === s.currentTermsVersion} onSubmit={(r) => save({ currentTermsVersion: current }, r)}>
          <label className="f">เงื่อนไขเวอร์ชันปัจจุบัน<select value={current} onChange={(e) => setCurrent(e.target.value)} disabled={!canEdit}><option value="">— ไม่มี —</option>{s.terms.map((t) => <option key={t.version}>{t.version}</option>)}</select></label>
          <p className="ad-muted">เมื่อเปลี่ยนเวอร์ชัน ลูกค้าทุกคนต้องยอมรับเวอร์ชันใหม่ก่อนสุ่มครั้งถัดไป การสุ่มที่ผ่านมาจะยังอ้างอิงเวอร์ชันที่ใช้ตอนสุ่ม</p>
        </ReasonForm>
      </div>
      <div className="ad-panel">
        <h2>เวอร์ชันที่เผยแพร่แล้ว (แก้ไขไม่ได้)</h2>
        {s.terms.length === 0 ? <p className="ad-muted">ยังไม่มีเงื่อนไขที่เผยแพร่</p> : s.terms.map((t) => (
          <details key={t.version}><summary><b>{t.version}</b> — เผยแพร่เมื่อ {fmt(t.publishedAt)} {t.version === s.currentTermsVersion ? <Tag kind="ok">ปัจจุบัน</Tag> : null}</summary><pre>{t.termsText}</pre><pre>{t.privacyText}</pre></details>
        ))}
      </div>
      <div className="ad-panel">
        <h2>เผยแพร่เวอร์ชันใหม่</h2>
        <ReasonForm label="เผยแพร่เงื่อนไขเวอร์ชันนี้" disabled={!canEdit || !f.version || !f.termsText || !f.privacyText} onSubmit={async (reason) => {
          await api(`${base}/settings/terms`, { method: 'POST', body: { ...f, reason } });
          setF({ version: '', termsText: '', privacyText: '' }); onSaved();
        }}>
          <div className="ad-form">
            <label className="f">ชื่อเวอร์ชัน<input value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} placeholder="เช่น 2026-12-v1" disabled={!canEdit} /></label>
            <label className="f wide">ข้อกำหนดและเงื่อนไข (ข้อความธรรมดา บรรทัดละ 1 ย่อหน้า)<textarea value={f.termsText} onChange={(e) => setF({ ...f, termsText: e.target.value })} disabled={!canEdit} style={{ minHeight: 160 }} /></label>
            <label className="f wide">ประกาศความเป็นส่วนตัว (ข้อความธรรมดา)<textarea value={f.privacyText} onChange={(e) => setF({ ...f, privacyText: e.target.value })} disabled={!canEdit} /></label>
          </div>
          <p className="ad-muted">เวอร์ชันที่เผยแพร่แล้วแก้ไขไม่ได้ หากต้องการแก้ข้อความ ให้เผยแพร่เวอร์ชันใหม่แล้วกำหนดเป็นเวอร์ชันปัจจุบัน</p>
        </ReasonForm>
      </div>
    </>
  );
}
