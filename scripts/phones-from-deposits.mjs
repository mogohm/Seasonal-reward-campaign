// Turns deposit exports (.xlsx / .csv) into phone-only member lists for the admin import.
//
//   node scripts/phones-from-deposits.mjs "<folder with the exports>" "<output folder>" [rows per file]
//
// Only the phone column is read out of each row; amounts, bank accounts and every other column are dropped
// and never written anywhere. The output is one or more CSV files with a single `phone` column, each small
// enough for one admin upload. Only counts are printed — never a phone number.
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
const stats = { rows: 0, valid: 0, restoredZero: 0, invalid: 0, empty: 0 };
const phones = new Set();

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
function take(v) {
  stats.rows++;
  const n = normalize(v);
  if (n.kind === 'empty') stats.empty++;
  else if (n.kind === 'invalid') stats.invalid++;
  else { stats.valid++; if (n.kind === 'restored') stats.restoredZero++; phones.add(n.phone); }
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
  let col = -1; let n = 0;
  for await (const line of rl) {
    const cells = splitCsvLine(n === 0 ? line.replace(/^﻿/, '') : line);
    if (col < 0) { if (n < 10) col = cells.findIndex((c) => PHONE_HEADER.test(c.trim())); n++; continue; }
    take(cells[col]);
  }
  return col >= 0 ? 1 : 0;
}

async function readXlsx(file) {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(file, { sharedStrings: 'cache', worksheets: 'emit', hyperlinks: 'ignore', styles: 'ignore' });
  let used = 0;
  for await (const ws of reader) {
    let col = -1; let n = 0;
    for await (const row of ws) {
      n++;
      if (col < 0) {
        if (n > 10) break; // no phone header near the top: not a data sheet (pivot, notes…)
        row.eachCell((cell, c) => { if (col < 0 && PHONE_HEADER.test(String(cell.text ?? '').trim())) col = c; });
        if (col >= 0) used++;
        continue;
      }
      const cell = row.getCell(col);
      take(cell.value === null || cell.value === undefined ? '' : (typeof cell.value === 'number' ? String(cell.value) : cell.text));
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

fs.mkdirSync(outDir, { recursive: true });
for (const old of fs.readdirSync(outDir)) if (/^phones-\d+\.csv$/.test(old)) fs.unlinkSync(path.join(outDir, old));
const all = [...phones].sort();
let part = 0;
for (let at = 0; at < all.length; at += perFile) {
  part++;
  fs.writeFileSync(path.join(outDir, `phones-${String(part).padStart(2, '0')}.csv`), 'phone\n' + all.slice(at, at + perFile).join('\n') + '\n', 'utf8');
}
console.log(JSON.stringify({ files: files.length, ...stats, uniquePhones: all.length, outputFiles: part, rowsPerFile: perFile }));
