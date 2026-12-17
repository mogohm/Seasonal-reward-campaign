import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, pool } from '@/server/db/pool';
import { batchRows, commitImport, errorRows, previewImport } from '@/server/imports/service';
import { drawOnce, errCode, makeAdmin, makeCampaign, makeCustomer, signIn } from '../helpers/db';

afterAll(closePool);
const csv = (lines: string[]) => Buffer.from(lines.join('\n'), 'utf8');
const HEAD = 'Brand ID,Registered Mobile,Total Chances';
const u = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6)}`;
let ph = 1000000 + Math.floor(Math.random() * 7000000);
const phone = () => `086${String(ph++).padStart(7, '0')}`;

async function xlsx(rows: (string | number | { formula: string })[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Customers');
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
async function eligibility(campaignId: string, brandId: string) {
  const r = await pool().query(
    `SELECT e.total_chances, e.used_chances, cu.normalized_mobile FROM eligibilities e JOIN customers cu ON cu.id = e.customer_id WHERE e.campaign_id = $1 AND cu.brand_id = $2`,
    [campaignId, brandId]);
  return r.rows[0] as { total_chances: number; used_chances: number; normalized_mobile: string } | undefined;
}

describe('import pipeline', () => {
  it('T21 multiple CSV + XLSX files: mapping, preview counts and commit', async () => {
    const c = await makeCampaign();
    const op = await makeAdmin(c, ['OPERATION']);
    const [a, b, d, e] = [`0A${u()}`, `B${u()}`, `00D${u()}`, `E${u()}`];
    const pa = phone(), pb = phone(), pd = phone(), pe = phone();
    const f1 = csv(['รหัสลูกค้าX,เบอร์X,สิทธิ์X', `${a},${pa},1`, `${b},+66${pb.slice(1)},2`]);
    const f2 = await xlsx([['รหัสลูกค้าX', 'เบอร์X', 'สิทธิ์X'], [d, pd, 3], [e, `${pe.slice(0, 3)}-${pe.slice(3, 6)}-${pe.slice(6)}`, 1]]);
    const files = [{ filename: 'one.csv', data: f1 }, { filename: 'two.xlsx', data: f2 }];

    const inspect = await previewImport(op, files, null, 'req'); // unknown headers → mapping step
    expect(inspect.needsMapping).toBe(true);
    if (!inspect.needsMapping) throw new Error('unreachable');
    expect(inspect.commonHeaders).toEqual(['รหัสลูกค้าX', 'เบอร์X', 'สิทธิ์X']);

    const p = await previewImport(op, files, { brandId: 'รหัสลูกค้าX', mobile: 'เบอร์X', chances: 'สิทธิ์X' }, 'req');
    if (p.needsMapping) throw new Error('unexpected mapping step');
    expect(p.stats).toMatchObject({ NEW: 4, INVALID: 0, CONFLICT: 0, total: 4 });
    expect(p.files.map((f) => f.rowCount)).toEqual([2, 2]);
    expect(await eligibility(c.id, a)).toBeUndefined(); // preview writes no customer data

    const done = await commitImport(op, p.batchId, p.previewVersion, 'req');
    expect(done.stats).toMatchObject({ IMPORTED: 4, NEW: 0 });
    expect(await eligibility(c.id, a)).toMatchObject({ total_chances: 1, normalized_mobile: pa });
    expect(await eligibility(c.id, b)).toMatchObject({ total_chances: 2, normalized_mobile: pb });
    expect(await eligibility(c.id, d)).toMatchObject({ total_chances: 3, normalized_mobile: pd }); // leading zeros kept (text cell)
    expect(await eligibility(c.id, e)).toMatchObject({ total_chances: 1, normalized_mobile: pe });
    // PII of successfully imported preview rows is purged immediately
    const left = await pool().query(`SELECT count(*)::int AS n FROM import_rows WHERE batch_id = $1 AND brand_id IS NOT NULL`, [p.batchId]);
    expect(left.rows[0].n).toBe(0);
    const audit = await pool().query(`SELECT redacted_changes FROM audit_events WHERE campaign_id = $1 AND action = 'IMPORT_COMMITTED'`, [c.id]);
    expect(audit.rowCount).toBe(1);
    expect(JSON.stringify(audit.rows[0].redacted_changes)).not.toContain(pa);
  });

  it('T22 numeric Excel ID cell (leading zero already lost) is flagged, never reconstructed', async () => {
    const c = await makeCampaign();
    const op = await makeAdmin(c, ['OPERATION']);
    const good = `00${u()}`;
    const data = await xlsx([['Brand ID', 'Registered Mobile', 'Total Chances'], [1234, phone(), 1], [good, phone(), 1], [`S${u()}`, 812345678, 1]]);
    const sci = csv([HEAD, `1.23E+11,${phone()},1`]);
    const p = await previewImport(op, [{ filename: 'ids.xlsx', data }, { filename: 'sci.csv', data: sci }], null, 'req');
    if (p.needsMapping) throw new Error('mapping');
    expect(p.stats).toMatchObject({ NEW: 1, INVALID: 3 });
    const rows = await batchRows(c.id, p.batchId, 'INVALID');
    expect(rows.map((r) => r.reasons).flat().sort()).toEqual(['ID_NUMERIC_CELL', 'ID_SCIENTIFIC_NOTATION', 'MOBILE_NUMERIC_CELL']);
    await commitImport(op, p.batchId, p.previewVersion, 'req');
    const guessed = await pool().query(`SELECT 1 FROM customers WHERE brand_id IN ('1234','00001234','01234') AND source = 'import:' || $1`, [p.batchId]);
    expect(guessed.rowCount).toBe(0);
    expect(await eligibility(c.id, good)).toBeDefined();
  });

  it('T23 same file re-import adds no rights; overlapping different file is idempotent row by row', async () => {
    const c = await makeCampaign();
    const op = await makeAdmin(c, ['OPERATION']);
    const [a, b, n] = [`RA${u()}`, `RB${u()}`, `RN${u()}`];
    const pa = phone(), pb = phone(), pn = phone();
    const file = { filename: 'batch.csv', data: csv([HEAD, `${a},${pa},2`, `${b},${pb},1`]) };
    const p1 = await previewImport(op, [file], null, 'req');
    if (p1.needsMapping) throw new Error('mapping');
    await commitImport(op, p1.batchId, p1.previewVersion, 'req');
    const again = await commitImport(op, p1.batchId, p1.previewVersion, 'req'); // double click on Confirm
    expect(again.alreadyCommitted).toBe(true);

    const p2 = await previewImport(op, [file], null, 'req'); // identical file uploaded again
    if (p2.needsMapping) throw new Error('mapping');
    expect(p2.alreadyImported).toBe(true);
    expect(p2.batchId).toBe(p1.batchId);

    const overlap = { filename: 'batch-v2.csv', data: csv([HEAD, `${a},${pa},2`, `${b},${pb},1`, `${n},${pn},1`]) };
    const p3 = await previewImport(op, [overlap], null, 'req');
    if (p3.needsMapping) throw new Error('mapping');
    expect(p3.stats).toMatchObject({ UNCHANGED: 2, NEW: 1 });
    await commitImport(op, p3.batchId, p3.previewVersion, 'req');
    expect((await eligibility(c.id, a))!.total_chances).toBe(2);
    expect((await eligibility(c.id, b))!.total_chances).toBe(1);
    const total = await pool().query(`SELECT count(*)::int AS n, sum(total_chances)::int AS chances FROM eligibilities WHERE campaign_id = $1`, [c.id]);
    expect(total.rows[0]).toEqual({ n: 3, chances: 4 });
  });

  it('T24 same ID with a different phone is a conflict and never overwrites (also when the clash appears between preview and commit)', async () => {
    const c = await makeCampaign();
    const op = await makeAdmin(c, ['OPERATION']);
    const existing = await makeCustomer(c, 1);
    const late = `LATE${u()}`;
    const p = await previewImport(op, [{ filename: 'conf.csv', data: csv([HEAD, `${existing.brandId},${phone()},1`, `${existing.brandId}x,${phone()},1`, `${late},${phone()},1`]) }], null, 'req');
    if (p.needsMapping) throw new Error('mapping');
    expect(p.stats).toMatchObject({ CONFLICT: 1, NEW: 2 });
    // someone else creates LATE with another phone after the preview was produced
    const other = await makeCampaign();
    await makeCustomer(other, 1, { brandId: late, mobile: phone() });
    const done = await commitImport(op, p.batchId, p.previewVersion, 'req');
    expect(done.stats).toMatchObject({ CONFLICT: 2, IMPORTED: 1 });
    expect((await eligibility(c.id, existing.brandId))!.normalized_mobile).toBe(existing.mobile);
    expect(await eligibility(c.id, late)).toBeUndefined();
    const err = await errorRows(c.id, p.batchId);
    expect(err.map((r) => r.reasons[0]).sort()).toEqual(['PHONE_MISMATCH_EXISTING', 'PHONE_MISMATCH_EXISTING']);
  });

  it('T24b supplied invalid/conflict fixture is classified row by row', async () => {
    const c = await makeCampaign();
    const op = await makeAdmin(c, ['OPERATION']);
    const p = await previewImport(op, [{ filename: 'customers-invalid-conflict.csv', data: fs.readFileSync('fixtures/customers-invalid-conflict.csv') }], null, 'req');
    if (p.needsMapping) throw new Error('mapping');
    const rows = await batchRows(c.id, p.batchId, null);
    const by = Object.fromEntries(rows.map((r) => [`${r.rowNo}`, `${r.status}:${(r.reasons as string[]).join('+')}`]));
    expect(by['3']).toBe('INVALID:MOBILE_INVALID');
    expect(by['4']).toBe('INVALID:MISSING_BRAND_ID');
    expect(by['5']).toBe('INVALID:CHANCES_INVALID');
    expect(by['6']).toBe('INVALID:CHANCES_INVALID');
    expect(by['7']).toBe('CONFLICT:DUPLICATE_ID_DIVERGENT');
    expect(by['8']).toBe('CONFLICT:DUPLICATE_ID_DIVERGENT');
  });

  it('T25 re-import after chances were used preserves used counter, total and reward history; differing total is a conflict', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 10 }] });
    const op = await makeAdmin(c, ['OPERATION']);
    const id = `USED${u()}`, p0 = phone();
    const first = await previewImport(op, [{ filename: 'a.csv', data: csv([HEAD, `${id},${p0},2`]) }], null, 'req');
    if (first.needsMapping) throw new Error('mapping');
    await commitImport(op, first.batchId, first.previewVersion, 'req');
    const cu = (await pool().query(`SELECT id FROM customers WHERE brand_id = $1`, [id])).rows[0];
    const cust = { id: cu.id as string, brandId: id, mobile: p0 };
    await signIn(c, cust);
    const d = await drawOnce(c, cust);

    for (const [name, chances, expected] of [['same.csv', 2, 'UNCHANGED'], ['more.csv', 5, 'CONFLICT'], ['less.csv', 1, 'CONFLICT']] as const) {
      const p = await previewImport(op, [{ filename: name, data: csv([HEAD, `${id},${p0},${chances}`, `PAD${u()},${phone()},1`]) }], null, 'req');
      if (p.needsMapping) throw new Error('mapping');
      expect(p.stats[expected]).toBe(1);
      await commitImport(op, p.batchId, p.previewVersion, 'req');
      expect(await eligibility(c.id, id)).toMatchObject({ total_chances: 2, used_chances: 1 });
    }
    const draws = await pool().query(`SELECT reference_id FROM draws WHERE campaign_id = $1 AND customer_id = $2`, [c.id, cust.id]);
    expect(draws.rows.map((r) => r.reference_id)).toEqual([d.result.reference]);
  });

  it('T26 hostile uploads are rejected safely: formulas, macros, wrong type, binary, oversize, too many rows', async () => {
    const c = await makeCampaign();
    const op = await makeAdmin(c, ['OPERATION']);
    const f = await previewImport(op, [
      { filename: 'f.csv', data: csv([HEAD, `=cmd|' /C calc'!A0,${phone()},1`, `@SUM(1+1),${phone()},1`, `OK${u()},${phone()},=1+1`, `-2+3,${phone()},1`]) },
      { filename: 'f.xlsx', data: await xlsx([['Brand ID', 'Registered Mobile', 'Total Chances'], [{ formula: '1+1' }, phone(), 1], [`X${u()}`, phone(), { formula: 'A1' }]]) },
    ], null, 'req');
    if (f.needsMapping) throw new Error('mapping');
    expect(f.stats).toMatchObject({ INVALID: 6, NEW: 0 });
    const rows = await batchRows(c.id, f.batchId, 'INVALID');
    expect(rows.every((r) => (r.reasons as string[]).includes('FORMULA_CELL'))).toBe(true);

    const withMacro = Buffer.concat([await xlsx([['Brand ID', 'Registered Mobile'], ['A', phone()]]), Buffer.from('xl/vbaProject.bin')]);
    expect(await errCode(previewImport(op, [{ filename: 'm.xlsx', data: withMacro }], null, 'req'))).toBe('FILE_MACRO');
    expect(await errCode(previewImport(op, [{ filename: 'm.xlsm', data: withMacro }], null, 'req'))).toBe('FILE_TYPE');
    expect(await errCode(previewImport(op, [{ filename: 'x.xlsx', data: Buffer.from('not a zip') }], null, 'req'))).toBe('FILE_TYPE');
    expect(await errCode(previewImport(op, [{ filename: 'x.exe', data: Buffer.from('MZ') }], null, 'req'))).toBe('FILE_TYPE');
    expect(await errCode(previewImport(op, [{ filename: 'bin.csv', data: Buffer.from([0x41, 0x00, 0x42]) }], null, 'req'))).toBe('FILE_NOT_TEXT');
    expect(await errCode(previewImport(op, [{ filename: 'bad.csv', data: Buffer.from([0xff, 0xfe, 0xfd]) }], null, 'req'))).toBe('FILE_ENCODING');
    expect(await errCode(previewImport(op, [{ filename: 'big.csv', data: Buffer.alloc(5 * 1024 * 1024 + 1, 0x61) }], null, 'req'))).toBe('FILE_TOO_LARGE');
    const many = [HEAD];
    for (let i = 0; i < 20001; i++) many.push(`M${i},0890000000,1`);
    expect(await errCode(previewImport(op, [{ filename: 'many.csv', data: csv(many) }], null, 'req'))).toBe('TOO_MANY_ROWS');
    expect(await errCode(previewImport(op, Array.from({ length: 11 }, (_, i) => ({ filename: `${i}.csv`, data: csv([HEAD, `Z${i},${phone()},1`]) })), null, 'req'))).toBe('TOO_MANY_FILES');
    const created = await pool().query(`SELECT count(*)::int AS n FROM eligibilities WHERE campaign_id = $1`, [c.id]);
    expect(created.rows[0].n).toBe(0);
  });

  it('missing chances use the configured default only when one is set; same mobile on several IDs goes to conflict review', async () => {
    const noDefault = await makeCampaign({ config: { mock: true } });
    const op1 = await makeAdmin(noDefault, ['OPERATION']);
    const p = await previewImport(op1, [{ filename: 'n.csv', data: csv(['Brand ID,Registered Mobile', `N${u()},${phone()}`]) }], null, 'req');
    if (p.needsMapping) throw new Error('mapping');
    expect(p.stats.INVALID).toBe(1);
    const withDefault = await makeCampaign({ config: { mock: true, defaultChances: 3 } });
    const op2 = await makeAdmin(withDefault, ['OPERATION']);
    const id = `DEF${u()}`, shared = phone();
    const q = await previewImport(op2, [{ filename: 'd.csv', data: csv(['Brand ID,Registered Mobile', `${id},${phone()}`, `S1${u()},${shared}`, `S2${u()},${shared}`]) }], null, 'req');
    if (q.needsMapping) throw new Error('mapping');
    expect(q.stats).toMatchObject({ NEW: 1, CONFLICT: 2 });
    await commitImport(op2, q.batchId, q.previewVersion, 'req');
    expect((await eligibility(withDefault.id, id))!.total_chances).toBe(3);
  });

  it('10,000-row file previews and commits (upper end of the expected audience)', async () => {
    const c = await makeCampaign();
    const op = await makeAdmin(c, ['OPERATION']);
    const tag = u();
    const lines = [HEAD];
    for (let i = 0; i < 10000; i++) lines.push(`BULK${tag}${String(i).padStart(5, '0')},09${String(10000000 + i)},1`);
    const t0 = Date.now();
    const p = await previewImport(op, [{ filename: 'bulk.csv', data: csv(lines) }], null, 'req');
    if (p.needsMapping) throw new Error('mapping');
    expect((p.stats.NEW ?? 0) + (p.stats.CONFLICT ?? 0)).toBe(10000);
    const done = await commitImport(op, p.batchId, p.previewVersion, 'req');
    expect((done.stats.IMPORTED ?? 0) + (done.stats.CONFLICT ?? 0)).toBe(10000);
    console.log(`[measure] 10k-row preview+commit: ${Date.now() - t0} ms (imported ${done.stats.IMPORTED})`);
  });
});
