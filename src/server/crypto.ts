import 'server-only';
import crypto from 'node:crypto';
import { env } from './env';

export const newId = (): string => crypto.randomUUID();
export const newToken = (): string => crypto.randomBytes(32).toString('base64url');
export const sha256 = (s: string | Buffer): string => crypto.createHash('sha256').update(s).digest('hex');
/** Keyed hash for rate-limit buckets so raw identifiers/IPs are never stored. */
export const keyedHash = (purpose: string, value: string): string =>
  crypto.createHmac('sha256', env.authSecret).update(`${purpose}\u0000${value}`).digest('hex').slice(0, 40);

export function timingSafeEqualStr(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Crockford base32 without I, L, O, U — unambiguous when read aloud to CS.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** High-entropy (60 bit) reference. It is a lookup handle, never an authentication credential. */
export function newReference(prefix: string): string {
  const bytes = crypto.randomBytes(12);
  let out = '';
  for (let i = 0; i < 12; i++) out += ALPHABET[bytes[i]! & 31];
  return `${prefix}-${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}

const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await new Promise<Buffer>((res, rej) => crypto.scrypt(password, salt, 32, SCRYPT, (e, k) => (e ? rej(e) : res(k))));
  return `scrypt$${SCRYPT.N}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, n, saltB64, keyB64] = stored.split('$');
  if (alg !== 'scrypt' || !n || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64url');
  const key = await new Promise<Buffer>((res, rej) =>
    crypto.scrypt(password, Buffer.from(saltB64, 'base64url'), expected.length, { ...SCRYPT, N: Number(n) }, (e, k) => (e ? rej(e) : res(k))));
  return crypto.timingSafeEqual(key, expected);
}
