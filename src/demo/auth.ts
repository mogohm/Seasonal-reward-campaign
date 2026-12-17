// INTERNAL DEMO ONLY — never imported by the production target (see scripts/verify-artifact.mjs).
// Access gate for the isolated demo build: a shared access code issues a signed, short-lived cookie.
// There is no database here; the demo cannot reach production data by construction.
import 'server-only';
import crypto from 'node:crypto';
import { cookies } from 'next/headers';

export const DEMO_COOKIE = 'src_demo';
const TTL_SECONDS = 8 * 60 * 60;

function secrets(): { secret: string; code: string } | null {
  const secret = process.env.DEMO_AUTH_SECRET ?? '';
  const code = process.env.DEMO_ACCESS_CODE ?? '';
  // Fail closed: a missing or weak configuration means nobody gets in.
  if (secret.length < 32 || code.length < 12) return null;
  return { secret, code };
}
export const demoConfigured = (): boolean => secrets() !== null;

const sign = (secret: string, exp: number): string => crypto.createHmac('sha256', secret).update(`demo-session.${exp}`).digest('base64url');
const safeEqual = (a: string, b: string): boolean =>
  crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());

// Small in-process limiter (the demo is a single internal instance): 5 attempts per IP per minute by default.
const maxAttempts = (): number => { const n = Number(process.env.DEMO_LOGIN_MAX_PER_MIN); return Number.isInteger(n) && n > 0 ? n : 5; };
const attempts = new Map<string, { n: number; resetAt: number }>();
export function allowAttempt(ip: string, now = Date.now()): boolean {
  if (attempts.size > 5000) attempts.clear();
  const a = attempts.get(ip);
  if (!a || a.resetAt <= now) { attempts.set(ip, { n: 1, resetAt: now + 60_000 }); return true; }
  a.n += 1;
  return a.n <= maxAttempts();
}

export function checkAccessCode(input: string): boolean {
  const s = secrets();
  return s !== null && safeEqual(input, s.code);
}

export async function startDemoSession(): Promise<void> {
  const s = secrets();
  if (!s) throw new Error('demo not configured');
  const exp = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  (await cookies()).set(DEMO_COOKIE, `${exp}.${sign(s.secret, exp)}`, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' && process.env.DEMO_INSECURE_COOKIE !== '1', path: '/', maxAge: TTL_SECONDS });
}

export async function endDemoSession(): Promise<void> {
  (await cookies()).delete(DEMO_COOKIE);
}

export async function hasDemoSession(): Promise<boolean> {
  const s = secrets();
  if (!s) return false;
  const raw = (await cookies()).get(DEMO_COOKIE)?.value ?? '';
  const [expStr, mac] = raw.split('.');
  const exp = Number(expStr);
  if (!mac || !Number.isInteger(exp) || exp * 1000 <= Date.now()) return false;
  return safeEqual(mac, sign(s.secret, exp));
}

/** CSRF guard for the two demo endpoints: custom header + same-origin. */
export function sameOrigin(req: Request): boolean {
  if (req.headers.get('x-requested-with') !== 'fetch') return false;
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try { return new URL(origin).host === (req.headers.get('x-forwarded-host') ?? req.headers.get('host')); } catch { return false; }
}
