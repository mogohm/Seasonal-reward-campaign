// Thai mobile normalisation shared by import and verification (and client pre-validation).
// Accepts 08XXXXXXXX, +668XXXXXXXX, 668XXXXXXXX, 00668XXXXXXXX with spaces, dashes, dots or parentheses.
const MOBILE_RE = /^0[689][0-9]{8}$/;

export function normalizeMobile(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/[\s\-().]/g, '');
  if (s.startsWith('+66')) s = '0' + s.slice(3);
  else if (s.startsWith('0066')) s = '0' + s.slice(4);
  else if (s.length === 11 && s.startsWith('66')) s = '0' + s.slice(2);
  return MOBILE_RE.test(s) ? s : null;
}

/** Brand ID is an opaque string: only outer whitespace is trimmed; leading zeros and case are preserved. */
export function cleanBrandId(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const s = input.trim();
  if (s.length < 1 || s.length > 64) return null;
  if (/[\u0000-\u001f\u007f]/.test(s)) return null;
  return s;
}

export function maskMobile(m: string): string {
  return m.length >= 6 ? `${m.slice(0, 2)}${'•'.repeat(m.length - 4)}${m.slice(-2)}` : '•'.repeat(m.length);
}

export function maskBrandId(id: string): string {
  if (id.length <= 2) return '•'.repeat(id.length);
  if (id.length <= 5) return `${'•'.repeat(id.length - 1)}${id.slice(-1)}`;
  return `${id.slice(0, 2)}${'•'.repeat(id.length - 4)}${id.slice(-2)}`;
}
