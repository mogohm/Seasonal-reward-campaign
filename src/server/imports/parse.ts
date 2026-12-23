import crypto from 'node:crypto';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { parseCsv } from '@/lib/csv';
import { cleanBrandId, normalizeMobile } from '@/lib/phone';

export type CellKind = 'string' | 'number' | 'formula' | 'empty' | 'other';
export interface Cell { text: string; kind: CellKind }
export interface ParsedFile { filename: string; hash: string; headers: string[]; rows: { rowNo: number; cells: Cell[] }[] }
export interface Mapping { /** null = the file has no ID column (phone-only campaigns): an internal ID is derived from the phone. */ brandId: string | null; mobile: string; chances: string | null; nickname?: string | null }

export class ImportFileError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

const EMPTY: Cell = { text: '', kind: 'empty' };

function csvCellOf(v: string): Cell {
  if (v === '') return EMPTY;
  // In CSV everything is text; treat spreadsheet-formula prefixes as hostile unless it is plainly a signed number/phone.
  if (/^[=@\t\r]/.test(v) || (/^[+-]/.test(v) && !/^[+-]?[0-9][0-9\s\-().]*$/.test(v))) return { text: v, kind: 'formula' };
  return { text: v, kind: 'string' };
}

function xlsxCellOf(cell: ExcelJS.Cell): Cell {
  const T = ExcelJS.ValueType;
  switch (cell.type) {
    case T.Null: case T.Merge: return EMPTY;
    case T.Number: return { text: String(cell.value), kind: 'number' };
    case T.String: case T.SharedString: case T.RichText: {
      const t = cell.text ?? '';
      if (t === '') return EMPTY;
      return /^[=@]/.test(t) ? { text: t, kind: 'formula' } : { text: t, kind: 'string' };
    }
    case T.Formula: return { text: '(formula)', kind: 'formula' };
    default: return { text: String(cell.text ?? ''), kind: 'other' };
  }
}

/** Parses one upload entirely in memory. Never evaluates formulas, never touches the filesystem. */
export async function parseFile(filenameRaw: string, buf: Buffer, maxRows: number): Promise<ParsedFile> {
  const filename = path.basename(filenameRaw).replace(/[^\w.\- ()฀-๿]/g, '_').slice(0, 120);
  const ext = path.extname(filename).toLowerCase();
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  let table: { rowNo: number; cells: Cell[] }[] = [];

  if (ext === '.csv') {
    if (buf.includes(0)) throw new ImportFileError('FILE_NOT_TEXT', 'CSV contains binary data.');
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { throw new ImportFileError('FILE_ENCODING', 'CSV must be UTF-8.'); }
    let rows: string[][];
    try { rows = parseCsv(text); } catch { throw new ImportFileError('FILE_MALFORMED', 'CSV is malformed.'); }
    table = rows.map((r, i) => ({ rowNo: i + 1, cells: r.map(csvCellOf) }));
  } else if (ext === '.xlsx') {
    if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw new ImportFileError('FILE_TYPE', 'Not a valid .xlsx file.');
    if (buf.includes('vbaProject')) throw new ImportFileError('FILE_MACRO', 'Workbooks with macros are rejected.');
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw new ImportFileError('FILE_MALFORMED', 'Workbook could not be read.'); }
    const ws = wb.worksheets[0];
    if (!ws) throw new ImportFileError('FILE_EMPTY', 'Workbook has no sheet.');
    if (ws.rowCount > maxRows + 50) throw new ImportFileError('TOO_MANY_ROWS', `More than ${maxRows} rows.`);
    ws.eachRow({ includeEmpty: false }, (row, rowNo) => {
      const cells: Cell[] = [];
      for (let c = 1; c <= Math.min(row.cellCount, 50); c++) cells.push(xlsxCellOf(row.getCell(c)));
      table.push({ rowNo, cells });
    });
  } else {
    // .xlsm/.xls/.xlsb and anything else: rejected (macros / legacy binary formats are out of scope).
    throw new ImportFileError('FILE_TYPE', 'Only .xlsx and .csv files are accepted.');
  }

  table = table.filter((r) => r.cells.some((c) => c.kind !== 'empty'));
  const head = table.shift();
  if (!head) throw new ImportFileError('FILE_EMPTY', 'File has no header row.');
  if (table.length > maxRows) throw new ImportFileError('TOO_MANY_ROWS', `More than ${maxRows} rows.`);
  const headers = head.cells.map((c) => c.text.trim());
  if (new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length) throw new ImportFileError('DUPLICATE_HEADERS', 'Header names must be unique.');
  return { filename, hash, headers, rows: table };
}

const SYNONYMS: Record<'brandId' | 'mobile' | 'chances' | 'nickname', RegExp> = {
  brandId: /^(brand\s*id|customer\s*id|brand_id|customer_id|member\s*id|player\s*id|id|รหัสลูกค้า)$/i,
  mobile: /^(registered\s*mobile|mobile|phone|phone\s*no\.?|tel|username|player\s*username|เบอร์โทร|เบอร์โทรศัพท์|เบอร์มือถือ|registered_mobile)$/i,
  chances: /^(total\s*chances|chances|สิทธิ์|จำนวนสิทธิ์|total_chances)$/i,
  nickname: /^(nick\s*name(\s*n8)?|n8\s*nick\s*name|nickname_n8|ชื่อเล่น|ชื่อเล่น\s*n8)$/i,
};
/** Header suggestion only — the admin confirms the mapping (real headers are pending, D05). */
export function suggestMapping(headers: string[]): Partial<Mapping> {
  const out: Partial<Mapping> = {};
  for (const k of ['brandId', 'mobile', 'chances', 'nickname'] as const) {
    const h = headers.find((x) => SYNONYMS[k].test(x.trim()));
    if (h) out[k] = h;
  }
  return out;
}

export type RowStatus = 'NEW' | 'UNCHANGED' | 'DUPLICATE' | 'INVALID' | 'CONFLICT';
export interface StagedRow {
  fileIndex: number; rowNo: number; brandId: string | null; mobileRaw: string | null; normalizedMobile: string | null;
  chances: number | null; chancesRaw: string | null; status: RowStatus; reasons: string[];
  /** Second identifier (N8 Nickname). Case is preserved; only outer whitespace is trimmed. */
  nickname?: string | null;
}
export interface ImportRules { defaultChances: number | null; allowZeroChances: boolean; sameMobileMultipleIds: 'CONFLICT' | 'ALLOW'; maxChances: number; /** true when the campaign verifies by nickname: a row without one cannot be used. */ requireNickname?: boolean; /** true when the campaign verifies by phone alone: the ID column is optional and a 9-digit numeric phone cell gets its leading 0 back. */ phoneOnly?: boolean }

/** Internal ID of a member known by phone alone. Deterministic, so the same phone uploaded again is the same member; the phone itself is not readable from it. */
export function phoneMemberId(normalizedMobile: string): string {
  return `TEL-${crypto.createHash('sha256').update(`member-by-phone:${normalizedMobile}`).digest('hex').slice(0, 20)}`;
}

/** Pure per-row validation + in-batch duplicate/conflict detection. No values are ever "repaired" by guessing. */
export function validateRows(files: ParsedFile[], mapping: Mapping, rules: ImportRules): StagedRow[] {
  const out: StagedRow[] = [];
  files.forEach((f, fileIndex) => {
    const col = (name: string | null) => (name === null ? -1 : f.headers.indexOf(name));
    const iId = col(mapping.brandId), iMobile = col(mapping.mobile), iCh = col(mapping.chances), iNick = col(mapping.nickname ?? null);
    for (const r of f.rows) {
      const id = r.cells[iId] ?? EMPTY, mob = r.cells[iMobile] ?? EMPTY, ch = iCh >= 0 ? (r.cells[iCh] ?? EMPTY) : EMPTY;
      const reasons: string[] = [];
      const derivedId = mapping.brandId === null && rules.phoneOnly === true;
      if ((iId < 0 && !derivedId) || iMobile < 0) reasons.push('COLUMN_NOT_MAPPED');
      const nick = iNick >= 0 ? (r.cells[iNick] ?? EMPTY) : EMPTY;
      if ([id, mob, ch, nick].some((c) => c.kind === 'formula')) reasons.push('FORMULA_CELL');
      let nickname: string | null = null;
      if (nick.kind === 'empty') { if (rules.requireNickname) reasons.push('MISSING_NICKNAME'); }
      else if (nick.kind === 'string') { nickname = cleanBrandId(nick.text); if (!nickname) reasons.push('NICKNAME_INVALID'); }
      else if (nick.kind !== 'formula') reasons.push('NICKNAME_NOT_TEXT'); // a numeric cell may have lost leading zeros — never guessed

      let brandId: string | null = null;
      // Phone-only campaigns: the ID is kept when the file has one for that row; a row without it still counts (ID derived from the phone).
      const noId = derivedId || (rules.phoneOnly === true && id.kind === 'empty');
      if (noId) { /* filled from the phone below */ }
      else if (id.kind === 'empty') reasons.push('MISSING_BRAND_ID');
      else if (id.kind === 'number') reasons.push('ID_NUMERIC_CELL'); // Excel may already have dropped leading zeros — cannot be reconstructed
      else if (/^[0-9]+([.,][0-9]+)?E\+?[0-9]+$/i.test(id.text.trim())) reasons.push('ID_SCIENTIFIC_NOTATION');
      else if (id.kind === 'string') { brandId = cleanBrandId(id.text); if (!brandId) reasons.push('ID_INVALID'); }
      else if (id.kind !== 'formula') reasons.push('ID_INVALID');

      let normalizedMobile: string | null = null;
      if (mob.kind === 'empty') reasons.push('MISSING_MOBILE');
      else if (mob.kind === 'number') {
        // Phone-only campaigns: 9 digits starting 6/8/9 can only be a Thai mobile whose leading 0 the spreadsheet dropped. Anything else is still refused.
        if (rules.phoneOnly && /^[689][0-9]{8}$/.test(mob.text)) normalizedMobile = `0${mob.text}`; else reasons.push('MOBILE_NUMERIC_CELL');
      }
      else if (mob.kind === 'string') { normalizedMobile = normalizeMobile(mob.text); if (!normalizedMobile) reasons.push('MOBILE_INVALID'); }
      else if (mob.kind !== 'formula') reasons.push('MOBILE_INVALID');
      if (noId && normalizedMobile) brandId = phoneMemberId(normalizedMobile);

      let chances: number | null = null;
      const min = rules.allowZeroChances ? 0 : 1;
      if (ch.kind === 'empty') {
        if (rules.defaultChances === null) reasons.push('CHANCES_MISSING_NO_DEFAULT'); else chances = rules.defaultChances;
      } else if ((ch.kind === 'string' && /^[0-9]{1,6}$/.test(ch.text.trim())) || (ch.kind === 'number' && /^[0-9]{1,6}$/.test(ch.text))) {
        chances = Number(ch.text.trim());
      } else if (ch.kind !== 'formula') reasons.push('CHANCES_INVALID');
      if (chances !== null && (chances < min || chances > rules.maxChances)) { reasons.push('CHANCES_OUT_OF_RANGE'); chances = null; }

      out.push({ fileIndex, rowNo: r.rowNo, brandId: brandId ?? (noId || id.kind === 'empty' ? null : id.text.slice(0, 80)), mobileRaw: mob.kind === 'empty' ? null : mob.text.slice(0, 40),
        normalizedMobile, chances, chancesRaw: ch.kind === 'empty' ? null : ch.text.slice(0, 20), status: reasons.length ? 'INVALID' : 'NEW', reasons, nickname });
    }
  });

  // In-batch duplicates: identical rows collapse (idempotent); divergent rows for one ID are ALL sent to conflict review.
  const byId = new Map<string, StagedRow[]>();
  for (const r of out) if (r.status === 'NEW') byId.set(r.brandId!, [...(byId.get(r.brandId!) ?? []), r]);
  for (const group of byId.values()) {
    if (group.length < 2) continue;
    const first = group[0]!;
    const same = group.every((g) => g.normalizedMobile === first.normalizedMobile && g.chances === first.chances);
    if (same) group.slice(1).forEach((g) => { g.status = 'DUPLICATE'; g.reasons.push('DUPLICATE_IN_BATCH'); });
    else group.forEach((g) => { g.status = 'CONFLICT'; g.reasons.push('DUPLICATE_ID_DIVERGENT'); });
  }
  if (rules.sameMobileMultipleIds === 'CONFLICT') {
    const byMobile = new Map<string, Set<string>>();
    for (const r of out) if (r.status === 'NEW') byMobile.set(r.normalizedMobile!, (byMobile.get(r.normalizedMobile!) ?? new Set()).add(r.brandId!));
    for (const r of out) if (r.status === 'NEW' && (byMobile.get(r.normalizedMobile!)?.size ?? 0) > 1) { r.status = 'CONFLICT'; r.reasons.push('SAME_MOBILE_MULTIPLE_IDS'); }
  }
  return out;
}

export interface ExistingCustomer { mobile: string; total: number | null }
/** Compares staged rows with current data. Existing data always wins: nothing is overwritten by import. */
export function classifyAgainstExisting(rows: StagedRow[], existing: Map<string, ExistingCustomer>, mobileOwners: Map<string, Set<string>>, rules: ImportRules, memberPhones: Set<string> = new Set()): void {
  for (const r of rows) {
    if (r.status !== 'NEW') continue;
    const ex = existing.get(r.brandId!);
    if (ex) {
      if (ex.mobile !== r.normalizedMobile) { r.status = 'CONFLICT'; r.reasons.push('PHONE_MISMATCH_EXISTING'); continue; }
      if (ex.total !== null) {
        if (ex.total === r.chances) { r.status = 'UNCHANGED'; r.reasons.push('ALREADY_IMPORTED'); }
        else { r.status = 'CONFLICT'; r.reasons.push('CHANCES_DIFFER_EXISTING'); }
        continue;
      }
    }
    // Phone-only campaigns: the phone is the member. If it is already in this campaign under another ID (with or without a real ID), nothing changes.
    if (rules.phoneOnly && !ex && memberPhones.has(r.normalizedMobile!)) { r.status = 'UNCHANGED'; r.reasons.push('PHONE_ALREADY_MEMBER'); continue; }
    if (rules.sameMobileMultipleIds === 'CONFLICT') {
      const owners = mobileOwners.get(r.normalizedMobile!);
      if (owners && [...owners].some((o) => o !== r.brandId)) { r.status = 'CONFLICT'; r.reasons.push('SAME_MOBILE_MULTIPLE_IDS'); }
    }
  }
}

export function batchChecksum(campaignId: string, files: ParsedFile[]): string {
  return crypto.createHash('sha256').update([campaignId, ...files.map((f) => f.hash).sort()].join('|')).digest('hex');
}
