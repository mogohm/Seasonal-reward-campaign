// Turns deposit exports (.xlsx / .csv) into member lists for the admin import of a phone-only campaign.
//
//   node scripts/phones-from-deposits.mjs "<folder with the exports>" "<output folder>" [rows per file]
//
// Only the phone column is read out of each row; amounts, bank accounts and every other column are dropped
// and never written anywhere. Where a file also has an account ID column ("Player ID"; set ID_HEADER to a
// regular expression for another name) the ID is kept next to its phone, but only when the pair is unambiguous:
// one ID per phone and one phone per ID. The output is one or more CSV files with the columns `phone,id`
// (id empty when unknown), each small enough for one admin upload. Only counts are printed — never a phone or an ID.
// Keep both folders OUTSIDE the repository: the output is real customer data.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import ExcelJS from 'exceljs';

const [, , inDir, outDir, perFileArg] = process.argv;
if (!inDir || !outDir) { console.error('usage: node scripts/phones-from-deposits.mjs <input folder> <output folder> [rows per file]'); process.exit(2); }
const perFile = Number(perFileArg ?? 20000);
const repo = path.resolve(import.meta.dirname, '..');
const rel = path.relative(repo, path.resolve(outDir));
if (!rel.startsWith('..') && !path.isAbsolute(rel)) { console.error('The output folder must be outside the repository.'); process.exit(2); }

const PHONE_HEADER = /^(username|player\s*username|registered\s*mobile|mobile|phone|phone\s*no\.?|tel|เบอร์โทร|เบอร์โทรศัพท์|เบอร์มือถือ)$/i;
const ID_HEADER = new RegExp(process.env.ID_HEADER ?? '^player\\s*id$', 'i');
const stats = { rows: 0, valid: 0, restoredZero: 0, invalid: 0, empty: 0 };
const phones = new Set();
const idsOfPhone = new Map(), phonesOfId = new Map();
const link = (m, k, v) => (m.get(k) ?? m.set(k, new Set()).get(k)).add(v);

/** Same rule as src/lib/phone.ts, plus: a 9-digit value starting 6/8/9 is a mobile whose leading 0 a spreadsheet dropped. */
function normalize(v) {
  let s = String(v ?? '').trim().replace(/[\s\-().]/g, '');
  if (!s) return { kind: 'empty' };
  if (s.startsWith('+66')) s = '0' + s.slice(3);
  else if (s.startsWith('0066')) s = '0' + s.slice(4);
  else if (s.length === 11 && s.startsWith('66')) s = '0' + s.slice(2);
  if (/^0[689][0-9]{8}$/.test(s)) return { kind: 'ok', phone: s };
  if (/^[689][0-9]{8}$/.test(s)) return { kind: 'restored', phone: '0' + s };
  return { kind: 'invalid' };
}
function take(v, idRaw) {
  stats.rows++;
  const n = normalize(v);
  if (n.kind === 'empty') { stats.empty++; return; }
  if (n.kind === 'invalid') { stats.invalid++; return; }
  stats.valid++;
  if (n.kind === 'restored') stats.restoredZero++;
  phones.add(n.phone);
  // An ID is kept only as plain text of a sane shape (a numeric spreadsheet cell may have lost characters).
  const id = typeof idRaw === 'string' ? idRaw.trim() : '';
  if (/^[A-Za-z0-9_-]{3,64}$/.test(id)) { link(idsOfPhone, n.phone, id); link(phonesOfId, id, n.phone); }
}

function splitCsvLine(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

async function readCsv(file) {
  const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  let col = -1; let idCol = -1; let n = 0;
  for await (const line of rl) {
    const cells = splitCsvLine(n === 0 ? line.replace(/^﻿/, '') : line);
    if (col < 0) {
      if (n < 10) { col = cells.findIndex((c) => PHONE_HEADER.test(c.trim())); idCol = cells.findIndex((c) => ID_HEADER.test(c.trim())); }
      n++;
      continue;
    }
    take(cells[col], idCol >= 0 ? cells[idCol] : undefined);
  }
  return col >= 0 ? 1 : 0;
}

async function readXlsx(file) {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(file, { sharedStrings: 'cache', worksheets: 'emit', hyperlinks: 'ignore', styles: 'ignore' });
  let used = 0;
  for await (const ws of reader) {
    let col = -1; let idCol = -1; let n = 0;
    for await (const row of ws) {
      n++;
      if (col < 0) {
        if (n > 10) break; // no phone header near the top: not a data sheet (pivot, notes…)
        row.eachCell((cell, c) => { const t = String(cell.text ?? '').trim(); if (col < 0 && PHONE_HEADER.test(t)) col = c; else if (idCol < 0 && ID_HEADER.test(t)) idCol = c; });
        if (col >= 0) used++; else idCol = -1;
        continue;
      }
      const cell = row.getCell(col);
      const idCell = idCol >= 0 ? row.getCell(idCol) : null;
      take(cell.value === null || cell.value === undefined ? '' : (typeof cell.value === 'number' ? String(cell.value) : cell.text), idCell && typeof idCell.value === 'string' ? idCell.value : undefined);
    }
  }
  return used;
}

const files = fs.readdirSync(inDir).filter((f) => /\.(xlsx|csv)$/i.test(f) && !f.startsWith('~$')).sort();
let i = 0;
for (const f of files) {
  i++;
  const before = { rows: stats.rows, uniq: phones.size };
  const sheets = /\.csv$/i.test(f) ? await readCsv(path.join(inDir, f)) : await readXlsx(path.join(inDir, f));
  console.log(`file ${i}/${files.length}: sheets with a phone column=${sheets}, rows=${stats.rows - before.rows}, new unique phones=${phones.size - before.uniq}`);
}

const all = [...phones].sort();
const ids = { withId: 0, phoneHasSeveralIds: 0, idHasSeveralPhones: 0 };
/** The ID of a phone, or '' when unknown or ambiguous (never guessed). */
const idOf = (p) => {
  const s = idsOfPhone.get(p);
  if (!s || s.size > 1) return '';
  const id = [...s][0];
  return phonesOfId.get(id).size > 1 ? '' : id;
};
for (const p of all) {
  const s = idsOfPhone.get(p);
  if (!s) continue;
  if (s.size > 1) ids.phoneHasSeveralIds++; else if (phonesOfId.get([...s][0]).size > 1) ids.idHasSeveralPhones++; else ids.withId++;
}

fs.mkdirSync(outDir, { recursive: true });
for (const old of fs.readdirSync(outDir)) if (/^phones-\d+\.csv$/.test(old)) fs.unlinkSync(path.join(outDir, old));
let part = 0;
for (let at = 0; at < all.length; at += perFile) {
  part++;
  fs.writeFileSync(path.join(outDir, `phones-${String(part).padStart(2, '0')}.csv`), 'phone,id\n' + all.slice(at, at + perFile).map((p) => `${p},${idOf(p)}`).join('\n') + '\n', 'utf8');
}
console.log(JSON.stringify({ files: files.length, ...stats, uniquePhones: all.length, ...ids, outputFiles: part, rowsPerFile: perFile }));
