// CSV output that is safe to open in spreadsheet software (formula-injection hardened) and a strict RFC 4180 reader.
const DANGEROUS = /^[=+\-@\t\r]/;

/** Neutralises cells a spreadsheet would evaluate as a formula by prefixing an apostrophe. */
export function neutralizeFormula(value: string): string {
  return DANGEROUS.test(value) ? `'${value}` : value;
}

export function csvCell(value: unknown): string {
  const s = neutralizeFormula(value === null || value === undefined ? '' : String(value));
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = ''; rows.push(row); row = [];
    } else cell += ch;
  }
  if (quoted) throw new Error('unterminated quoted field');
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}
