'use client';

import { useState, type FormEvent } from 'react';
import { api } from '@/lib/http-gateway';
import { Alert, Denied, Drawer, errText, fmt, NoCampaign, ReasonForm, StatusTag, Tabs, useAdmin, useLoad } from './ui';
import { statusTh } from './th';

interface Customer { customerId: string; brandId: string; mobile: string; totalChances: number; usedChances: number; remaining: number; status: string; version: number }
interface CustomerList { masked: boolean; items: Customer[]; nextCursor: string | null }
interface Detail extends Customer { masked: boolean; draws: { reference: string; chanceNo: number; outcome: string; claimStatus: string; rewardName: string | null; displayValue: string | null; createdAt: string }[];
  adjustments: { createdAt: string; reason: string | null; actor: string | null; changes: Record<string, unknown> }[] }

const TABS = [['list', 'ลูกค้า'], ['add', 'เพิ่มทีละราย'], ['import', 'นำเข้าข้อมูล'], ['history', 'ประวัติการนำเข้า']] as const;

export function CustomersPage() {
  const { campaign, can } = useAdmin();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('list');
  if (!campaign) return <NoCampaign />;
  if (!can('customers.view')) return <Denied what="หน้าลูกค้า" />;
  const tabs = can('import.manage') ? TABS : TABS.slice(0, 1);
  return (
    <>
      <h1>ลูกค้าและการนำเข้า</h1>
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'list' ? <CustomerList /> : tab === 'add' ? <AddMember /> : tab === 'import' ? <ImportWizard onDone={() => setTab('history')} /> : <ImportHistory />}
    </>
  );
}

/** One member typed in by hand: same rules as the file import, one row at a time. */
function AddMember() {
  const { base } = useAdmin();
  const [mobile, setMobile] = useState('');
  const [brandId, setBrandId] = useState('');
  const [chances, setChances] = useState('');
  const [done, setDone] = useState<string | null>(null);
  return (
    <div className="ad-panel" data-testid="add-member">
      <h2>เพิ่มสมาชิกทีละราย</h2>
      <p className="ad-muted">ใช้กติกาเดียวกับการนำเข้าไฟล์: เพิ่มได้เฉพาะรายใหม่ ไม่แก้ไขสมาชิกเดิม เบอร์หรือ ID ที่ซ้ำกับที่มีอยู่จะถูกปฏิเสธ ถ้าแคมเปญตรวจสิทธิ์ด้วยเบอร์โทร เว้นช่อง ID ว่างได้</p>
      {done ? <Alert kind="ok">{done}</Alert> : null}
      <ReasonForm label="เพิ่มสมาชิก" onSubmit={async (reason) => {
        setDone(null);
        const r = await api<{ totalChances: number; idTyped: boolean }>(`${base}/customers`, { method: 'POST', body: { mobile: mobile.trim(), brandId: brandId.trim() || null, ...(chances.trim() ? { totalChances: Number(chances) } : {}), reason } });
        setDone(`เพิ่มสมาชิกแล้ว (${r.totalChances} สิทธิ์${r.idTyped ? '' : ' • ไม่มี ID ใช้เบอร์โทรอย่างเดียว'})`);
        setMobile(''); setBrandId(''); setChances('');
      }}>
        <div className="ad-form">
          <label className="f">เบอร์มือถือ (จำเป็น)<input value={mobile} onChange={(e) => setMobile(e.target.value)} inputMode="tel" autoComplete="off" maxLength={20} placeholder="08XXXXXXXX" required /></label>
          <label className="f">ID บัญชี (ถ้ามี)<input value={brandId} onChange={(e) => setBrandId(e.target.value)} autoComplete="off" maxLength={64} /></label>
          <label className="f">จำนวนสิทธิ์ (เว้นว่าง = ค่าเริ่มต้นของแคมเปญ)<input value={chances} onChange={(e) => setChances(e.target.value.replace(/\D/g, ''))} inputMode="numeric" maxLength={4} /></label>
        </div>
      </ReasonForm>
    </div>
  );
}

function CustomerList() {
  const { base, can } = useAdmin();
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const qs = new URLSearchParams();
  if (q) qs.set('q', q);
  if (cursor) qs.set('cursor', cursor);
  const { data, error, reload } = useLoad<CustomerList>(`${base}/customers?${qs}`);
  return (
    <div className="ad-panel">
      <form className="ad-row" onSubmit={(e: FormEvent) => { e.preventDefault(); setCursor(null); setQ(input.trim()); }}>
        <label className="f" style={{ flex: '1 1 260px' }}>Brand ID หรือเบอร์มือถือที่ลงทะเบียน (ต้องตรงทั้งหมด)<input value={input} onChange={(e) => setInput(e.target.value)} maxLength={80} /></label>
        <button type="submit" className="primary">ค้นหา</button>
        <button type="button" onClick={() => { setInput(''); setQ(''); setCursor(null); }}>ล้าง</button>
      </form>
      <p className="ad-muted">{data?.masked ? 'ข้อมูลระบุตัวตนถูกปิดบังตามสิทธิ์ของคุณ' : 'แสดงข้อมูลระบุตัวตนเต็มตามสิทธิ์ของคุณ ระบบบันทึกการค้นหาและการเปิดดูรายละเอียด'} ค้นหาได้เฉพาะค่าที่ตรงทั้งหมดเท่านั้น</p>
      {error ? <Alert kind="bad">{error}</Alert> : null}
      <div className="ad-scroll">
        <table>
          <thead><tr><th>Brand ID</th><th>เบอร์มือถือ</th><th className="num">สิทธิ์ทั้งหมด</th><th className="num">ใช้แล้ว</th><th className="num">คงเหลือ</th><th>สถานะ</th></tr></thead>
          <tbody>{data?.items.map((c) => (
            <tr key={c.customerId} className="click" tabIndex={0} onClick={() => setOpen(c.customerId)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(c.customerId); }}>
              <td>{c.brandId}</td><td>{c.mobile}</td><td className="num">{c.totalChances}</td><td className="num">{c.usedChances}</td><td className="num">{c.remaining}</td><td><StatusTag status={c.status} /></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {data && data.items.length === 0 ? <p className="ad-muted">ไม่พบลูกค้า</p> : null}
      <div className="ad-row end" style={{ marginTop: 10 }}>
        {cursor ? <button type="button" onClick={() => setCursor(null)}>หน้าแรก</button> : null}
        {data?.nextCursor ? <button type="button" onClick={() => setCursor(data.nextCursor)}>หน้าถัดไป</button> : null}
      </div>
      {open ? <CustomerDrawer id={open} canAdjust={can('eligibility.adjust')} onClose={() => setOpen(null)} onChanged={reload} /> : null}
    </div>
  );
}

function CustomerDrawer({ id, canAdjust, onClose, onChanged }: { id: string; canAdjust: boolean; onClose: () => void; onChanged: () => void }) {
  const { base } = useAdmin();
  const { data, error, reload } = useLoad<Detail>(`${base}/customers/${id}`);
  const [total, setTotal] = useState<number | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [newId, setNewId] = useState('');
  return (
    <Drawer title="ข้อมูลลูกค้า" onClose={onClose}>
      {error ? <Alert kind="bad">{error}</Alert> : null}
      {data ? (
        <>
          <dl className="ad-dl">
            <dt>Brand ID</dt><dd>{data.brandId}</dd><dt>เบอร์มือถือที่ลงทะเบียน</dt><dd>{data.mobile}</dd>
            <dt>สิทธิ์</dt><dd>ใช้แล้ว {data.usedChances} จาก {data.totalChances} (คงเหลือ {data.remaining})</dd><dt>สถานะ</dt><dd><StatusTag status={data.status} /></dd>
          </dl>
          <h3>ประวัติรางวัล</h3>
          {data.draws.length === 0 ? <p className="ad-muted">ยังไม่มีการสุ่ม</p> : (
            <table><thead><tr><th>#</th><th>เลขอ้างอิง</th><th>ผล</th><th>การรับสิทธิ์</th><th>เวลา</th></tr></thead>
              <tbody>{data.draws.map((d) => <tr key={d.reference}><td>{d.chanceNo}</td><td>{d.reference}</td><td>{d.outcome === 'COUPON' ? `${d.rewardName} ${d.displayValue}` : 'ไม่ได้รางวัล'}</td><td><StatusTag status={d.claimStatus} /></td><td>{fmt(d.createdAt)}</td></tr>)}</tbody></table>
          )}
          <h3>ประวัติการปรับสิทธิ์</h3>
          {data.adjustments.length === 0 ? <p className="ad-muted">ไม่มีการปรับสิทธิ์ด้วยมือ</p> : data.adjustments.map((a, i) => (
            <div key={i} className="ad-muted">{fmt(a.createdAt)} • {a.actor} • {a.reason}<pre>{JSON.stringify(a.changes)}</pre></div>
          ))}
          {canAdjust ? (
            <>
              <h3>ปรับสิทธิ์</h3>
              <ReasonForm label="ยืนยันการปรับสิทธิ์" onSubmit={async (reason) => {
                await api(`${base}/eligibilities/${id}`, { method: 'PATCH', body: { totalChances: total ?? data.totalChances, status: status ?? data.status, expectedVersion: data.version, reason } });
                setTotal(null); setStatus(null); reload(); onChanged();
              }}>
                <div className="ad-form">
                  <label className="f">จำนวนสิทธิ์รวม (ขั้นต่ำ {data.usedChances})<input type="number" min={data.usedChances} max={1000} value={total ?? data.totalChances} onChange={(e) => setTotal(Number(e.target.value))} /></label>
                  <label className="f">สถานะ<select value={status ?? data.status} onChange={(e) => setStatus(e.target.value)}><option value="ELIGIBLE">{statusTh('ELIGIBLE')}</option><option value="BLOCKED">{statusTh('BLOCKED')}</option></select></label>
                </div>
                <p className="ad-muted">การนำเข้าไฟล์จะไม่เปลี่ยนจำนวนสิทธิ์ที่มีอยู่ การปรับสิทธิ์ทำได้จากหน้านี้เท่านั้น และระบบบันทึกทุกครั้ง</p>
              </ReasonForm>
              <h3>แก้ไข ID บัญชี</h3>
              <div data-testid="change-id">
                <ReasonForm label="ยืนยันการแก้ไข ID" onSubmit={async (reason) => {
                  await api(`${base}/customers/${id}`, { method: 'PATCH', body: { brandId: newId.trim(), reason } });
                  setNewId(''); reload(); onChanged();
                }}>
                  <div className="ad-form">
                    <label className="f">ID ใหม่<input value={newId} onChange={(e) => setNewId(e.target.value)} autoComplete="off" maxLength={64} required /></label>
                  </div>
                  <p className="ad-muted">เปลี่ยนเฉพาะ ID เบอร์โทร สิทธิ์ และผลการเล่นไม่เปลี่ยน ID ที่เป็นของสมาชิกรายอื่นจะถูกปฏิเสธ แถวที่ส่งเข้าชีตไปแล้วจะยังเป็น ID เดิม</p>
                </ReasonForm>
              </div>
            </>
          ) : null}
        </>
      ) : null}
    </Drawer>
  );
}

/* ───────────────────────── Import wizard ───────────────────────── */
interface Inspect { needsMapping: true; files: { filename: string; headers: string[]; rowCount: number }[]; commonHeaders: string[]; suggested: { brandId?: string; mobile?: string; chances?: string; nickname?: string } }
interface Preview { needsMapping: false; alreadyImported: boolean; batchId: string; previewVersion: number; stats: Record<string, number>; files: { filename: string; rowCount: number }[]; mapping: { brandId: string | null; mobile: string; chances: string | null; nickname?: string | null } }
interface Row { seq: number; fileIndex: number; rowNo: number; brandId: string | null; mobileRaw: string | null; chances: number | null; chancesRaw: string | null; status: string; reasons: string[] }

const REASONS: Record<string, string> = {
  MISSING_NICKNAME: 'ไม่มี N8 Nickname', NICKNAME_INVALID: 'N8 Nickname ไม่ถูกต้อง', NICKNAME_NOT_TEXT: 'N8 Nickname ต้องเป็นเซลล์ข้อความ', NICKNAME_DIFFERS_EXISTING: 'N8 Nickname ไม่ตรงกับที่บันทึกไว้เดิม',
  MISSING_BRAND_ID: 'ไม่มี Brand ID', MISSING_MOBILE: 'ไม่มีเบอร์มือถือ', FORMULA_CELL: 'ไม่รับเซลล์ที่เป็นสูตรหรือคล้ายสูตร', ID_NUMERIC_CELL: 'Brand ID ถูกเก็บเป็นตัวเลขใน Excel — เลข 0 นำหน้าอาจหาย กรุณาแก้ไฟล์ต้นทางให้เป็นข้อความ',
  ID_SCIENTIFIC_NOTATION: 'Brand ID อยู่ในรูปเลขยกกำลัง — ค่าเดิมสูญหาย', ID_INVALID: 'Brand ID ไม่ถูกต้อง', MOBILE_NUMERIC_CELL: 'เบอร์มือถือถูกเก็บเป็นตัวเลข — เลข 0 นำหน้าหาย กรุณาแก้ไฟล์ต้นทางให้เป็นข้อความ', MOBILE_INVALID: 'ไม่ใช่เบอร์มือถือไทยที่ถูกต้อง',
  CHANCES_MISSING_NO_DEFAULT: 'ไม่มีจำนวนสิทธิ์ และยังไม่ได้ตั้งค่าเริ่มต้นที่อนุมัติ', CHANCES_INVALID: 'จำนวนสิทธิ์ต้องเป็นจำนวนเต็ม', CHANCES_OUT_OF_RANGE: 'จำนวนสิทธิ์อยู่นอกช่วงที่อนุญาต',
  DUPLICATE_IN_BATCH: 'ซ้ำกันทุกค่าในการนำเข้าครั้งนี้ (นับครั้งเดียว)', DUPLICATE_ID_DIVERGENT: 'Brand ID เดียวกันแต่ข้อมูลไม่ตรงกัน', SAME_MOBILE_MULTIPLE_IDS: 'เบอร์มือถือเดียวกันอยู่ในหลาย Brand ID (นโยบาย: ส่งตรวจสอบ)',
  PHONE_MISMATCH_EXISTING: 'มี Brand ID นี้อยู่แล้วด้วยเบอร์มือถืออื่น — ไม่เขียนทับ', CHANCES_DIFFER_EXISTING: 'ลูกค้ามีจำนวนสิทธิ์ต่างจากในไฟล์ — ให้ใช้การปรับสิทธิ์ที่มีการบันทึก', ALREADY_IMPORTED: 'นำเข้าแล้วด้วยข้อมูลเดียวกัน', COLUMN_NOT_MAPPED: 'ยังไม่ได้จับคู่คอลัมน์', ID_COLUMN_REQUIRED: 'แคมเปญนี้ต้องมีคอลัมน์ Brand ID', PHONE_ALREADY_MEMBER: 'เบอร์นี้เป็นสมาชิกของแคมเปญอยู่แล้ว',
};

function ImportWizard({ onDone }: { onDone: () => void }) {
  const { base } = useAdmin();
  const [files, setFiles] = useState<File[]>([]);
  const [inspect, setInspect] = useState<Inspect | null>(null);
  const [mapping, setMapping] = useState<{ brandId: string; mobile: string; chances: string; nickname: string }>({ brandId: '', mobile: '', chances: '', nickname: '' });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [rowFilter, setRowFilter] = useState('NEW');
  const [result, setResult] = useState<{ stats: Record<string, number> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rows = useLoad<{ rows: Row[] }>(preview && !preview.alreadyImported ? `${base}/imports/${preview.batchId}/rows?status=${rowFilter}` : null, [result]);

  async function send(withMapping: boolean) {
    setBusy(true); setError(null);
    try {
      const form = new FormData();
      for (const f of files) form.append('files', f, f.name);
      if (withMapping) form.append('mapping', JSON.stringify({ brandId: mapping.brandId || null, mobile: mapping.mobile, chances: mapping.chances || null, nickname: mapping.nickname || null }));
      const out = await api<Inspect | Preview>(`${base}/imports/preview`, { method: 'POST', form });
      if (out.needsMapping) {
        setInspect(out); setPreview(null);
        setMapping({ brandId: out.suggested.brandId ?? '', mobile: out.suggested.mobile ?? '', chances: out.suggested.chances ?? '', nickname: out.suggested.nickname ?? '' });
      } else { setPreview(out); setInspect(null); setMapping({ brandId: out.mapping.brandId ?? '', mobile: out.mapping.mobile, chances: out.mapping.chances ?? '', nickname: out.mapping.nickname ?? '' }); }
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function commit() {
    if (!preview) return;
    setBusy(true); setError(null);
    try { setResult(await api(`${base}/imports/${preview.batchId}/commit`, { method: 'POST', body: { previewVersion: preview.previewVersion } })); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  const reset = () => { setFiles([]); setInspect(null); setPreview(null); setResult(null); setError(null); };
  const stat = (k: string, label: string) => <div className="ad-kpi" key={k}><b>{(result?.stats ?? preview?.stats)?.[k] ?? 0}</b><span>{label}</span></div>;

  return (
    <div className="ad-panel" style={{ display: 'grid', gap: 14 }}>
      <h2>1. อัปโหลดไฟล์</h2>
      <p className="ad-muted">รองรับ .xlsx หรือ .csv (UTF-8) เลือกได้หลายไฟล์ ให้ตั้งคอลัมน์ Brand ID และเบอร์มือถือเป็นรูปแบบ <b>ข้อความ (Text)</b> ใน Excel เพื่อไม่ให้เลข 0 นำหน้าหาย ระบบไม่รับไฟล์ที่มีมาโครหรือสูตร ไฟล์ตัวอย่าง: fixtures/customers-template.xlsx</p>
      <input type="file" multiple accept=".xlsx,.csv" aria-label="ไฟล์นำเข้า" onChange={(e) => { reset(); setFiles([...(e.target.files ?? [])]); }} />
      {files.length ? <div className="ad-row"><button type="button" className="primary" disabled={busy} onClick={() => void send(false)}>{busy ? 'กำลังอ่าน…' : 'อ่านไฟล์'}</button><span className="ad-muted">{files.map((f) => f.name).join(', ')}</span></div> : null}
      {error ? <Alert kind="bad">{error}</Alert> : null}

      {inspect ? (
        <>
          <h2>2. จับคู่คอลัมน์</h2>
          <p className="ad-muted">หัวคอลัมน์ที่พบในทุกไฟล์: {inspect.commonHeaders.join(', ') || 'ไม่มี'}</p>
          <div className="ad-form">
            {([['brandId', 'คอลัมน์ Brand ID (จำเป็น ยกเว้นแคมเปญที่ยืนยันด้วยเบอร์โทรอย่างเดียว)'], ['mobile', 'คอลัมน์เบอร์มือถือที่ลงทะเบียน (จำเป็น)'], ['chances', 'คอลัมน์จำนวนสิทธิ์ (ไม่บังคับ)'], ['nickname', 'คอลัมน์ N8 Nickname (จำเป็นเมื่อแคมเปญยืนยันตัวตนด้วย Nickname)']] as const).map(([k, label]) => (
              <label className="f" key={k}>{label}
                <select value={mapping[k]} onChange={(e) => setMapping((m) => ({ ...m, [k]: e.target.value }))}>
                  <option value="">{k === 'chances' ? '— ไม่มีในไฟล์ (ใช้ค่าเริ่มต้นที่อนุมัติ) —' : k === 'nickname' ? '— ไม่มีในไฟล์ —' : k === 'brandId' ? '— ไม่มีในไฟล์ (ใช้เบอร์โทรอย่างเดียว) —' : '— เลือก —'}</option>
                  {inspect.commonHeaders.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
            ))}
          </div>
          <div className="ad-row"><button type="button" className="primary" disabled={busy || !mapping.mobile} onClick={() => void send(true)}>ตรวจสอบข้อมูล</button></div>
        </>
      ) : null}

      {preview ? (
        <>
          <h2>3. ตรวจสอบผลก่อนนำเข้า</h2>
          {preview.alreadyImported ? <Alert kind="warn">ไฟล์ชุดนี้ถูกนำเข้าไปแล้ว ระบบจะไม่เพิ่มข้อมูลซ้ำ</Alert> : null}
          <p className="ad-muted">การจับคู่: Brand ID ← {preview.mapping.brandId ? `“${preview.mapping.brandId}”` : 'ไม่มีในไฟล์ (รหัสภายในสร้างจากเบอร์โทร)'}, เบอร์มือถือ ← “{preview.mapping.mobile}”, จำนวนสิทธิ์ ← {preview.mapping.chances ? `“${preview.mapping.chances}”` : 'ค่าเริ่มต้นที่อนุมัติ'}{preview.mapping.nickname ? `, N8 Nickname ← “${preview.mapping.nickname}”` : ''} ไฟล์: {preview.files.map((f) => `${f.filename} (${f.rowCount} แถว)`).join(', ')}</p>
          <div className="ad-grid">
            {result ? stat('IMPORTED', 'นำเข้าแล้ว') : stat('NEW', 'ถูกต้อง — จะถูกเพิ่ม')}
            {stat('UNCHANGED', 'มีอยู่แล้ว (ไม่เปลี่ยนแปลง)')}{stat('DUPLICATE', 'ซ้ำในไฟล์')}{stat('INVALID', 'ไม่ถูกต้อง')}{stat('CONFLICT', 'ขัดแย้ง — ต้องตรวจสอบ')}
          </div>
          {!preview.alreadyImported ? (
            <>
              <Tabs tabs={[['NEW', 'ถูกต้อง'], ['INVALID', 'ไม่ถูกต้อง'], ['CONFLICT', 'ขัดแย้ง'], ['UNCHANGED', 'ไม่เปลี่ยนแปลง'], ['DUPLICATE', 'ซ้ำ']] as const} value={rowFilter as 'NEW'} onChange={setRowFilter} />
              <div className="ad-scroll">
                <table>
                  <thead><tr><th>ไฟล์</th><th className="num">แถว</th><th>Brand ID</th><th>เบอร์มือถือ</th><th>จำนวนสิทธิ์</th><th>สาเหตุ</th></tr></thead>
                  <tbody>{rows.data?.rows.map((r) => (
                    <tr key={r.seq}><td>{preview.files[r.fileIndex]?.filename ?? r.fileIndex + 1}</td><td className="num">{r.rowNo}</td><td>{r.brandId ?? '—'}</td><td>{r.mobileRaw ?? '—'}</td><td>{r.chances ?? r.chancesRaw ?? '—'}</td>
                      <td>{r.reasons.map((x) => REASONS[x] ?? x).join('; ') || '—'}</td></tr>
                  ))}</tbody>
                </table>
                {rows.data && rows.data.rows.length === 0 ? <p className="ad-muted">ไม่มีแถวในกลุ่มนี้{result ? ' (ข้อมูลส่วนบุคคลของแถวที่ประมวลผลแล้วถูกลบออก)' : ''}</p> : <p className="ad-muted">แสดงสูงสุด 200 แถว</p>}
              </div>
              <a className="btn" href={`${base}/imports/${preview.batchId}/errors`}>ดาวน์โหลดแถวที่ไม่ถูกต้อง / ขัดแย้ง (CSV)</a>
            </>
          ) : null}
          {result ? (
            <>
              <Alert kind="ok">นำเข้าสำเร็จ: เพิ่มลูกค้า {result.stats.IMPORTED ?? 0} ราย สิทธิ์เดิมและประวัติรางวัลไม่ถูกแก้ไข</Alert>
              <div className="ad-row"><button type="button" onClick={reset}>นำเข้าไฟล์เพิ่ม</button><button type="button" onClick={onDone}>ดูประวัติการนำเข้า</button></div>
            </>
          ) : !preview.alreadyImported ? (
            <>
              <h2>4. ยืนยัน</h2>
              <div className="ad-row">
                <button type="button" className="primary" disabled={busy || (preview.stats.NEW ?? 0) === 0} onClick={() => void commit()}>{busy ? 'กำลังนำเข้า…' : `ยืนยันนำเข้าลูกค้า ${preview.stats.NEW ?? 0} ราย`}</button>
                <button type="button" onClick={reset}>ยกเลิก</button>
              </div>
              <p className="ad-muted">แถวที่ไม่ถูกต้องและแถวที่ขัดแย้งจะถูกข้าม ระบบไม่เขียนทับข้อมูลลูกค้าเดิม</p>
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function ImportHistory() {
  const { base } = useAdmin();
  const { data, error } = useLoad<{ batches: { id: string; status: string; stats: Record<string, number>; createdAt: string; committedAt: string | null; actor: string; files: { filename: string; rowCount: number }[] }[] }>(`${base}/imports`);
  return (
    <div className="ad-panel ad-scroll">
      {error ? <Alert kind="bad">{error}</Alert> : null}
      <table>
        <thead><tr><th>สร้างเมื่อ</th><th>โดย</th><th>ไฟล์</th><th>สถานะ</th><th className="num">นำเข้าแล้ว</th><th className="num">ไม่เปลี่ยนแปลง</th><th className="num">ไม่ถูกต้อง</th><th className="num">ขัดแย้ง</th><th /></tr></thead>
        <tbody>{data?.batches.map((b) => (
          <tr key={b.id}><td>{fmt(b.createdAt)}</td><td>{b.actor}</td><td>{b.files.map((f) => `${f.filename} (${f.rowCount})`).join(', ')}</td><td><StatusTag status={b.status} /></td>
            <td className="num">{b.stats.IMPORTED ?? 0}</td><td className="num">{b.stats.UNCHANGED ?? 0}</td><td className="num">{b.stats.INVALID ?? 0}</td><td className="num">{b.stats.CONFLICT ?? 0}</td>
            <td>{(b.stats.INVALID ?? 0) + (b.stats.CONFLICT ?? 0) > 0 ? <a className="btn" href={`${base}/imports/${b.id}/errors`}>ไฟล์ข้อผิดพลาด (CSV)</a> : null}</td></tr>
        ))}</tbody>
      </table>
      {data && data.batches.length === 0 ? <p className="ad-muted">ยังไม่มีการนำเข้า</p> : null}
      <p className="ad-muted">ดาวน์โหลดรายงานข้อผิดพลาดได้จนกว่าจะครบระยะเวลาเก็บผลตรวจสอบ หลังจากนั้นแถวที่ถูกปฏิเสธจะถูกลบ</p>
    </div>
  );
}
