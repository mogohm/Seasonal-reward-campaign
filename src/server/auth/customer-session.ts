import 'server-only';
import { cookies } from 'next/headers';
import type { Db, Tx } from '../db/pool';
import { pool } from '../db/pool';
import { newId, newToken, sha256 } from '../crypto';
import { env } from '../env';
import { fail } from '../errors';

// Opaque random token in an HttpOnly cookie; only its SHA-256 is stored. Separate cookie from admin/demo.
export const CUSTOMER_COOKIE = 'src_customer';

export interface CustomerSession { id: string; campaignId: string; customerId: string | null }

export async function readSessionToken(): Promise<string | null> {
  return (await cookies()).get(CUSTOMER_COOKIE)?.value ?? null;
}

export async function setSessionCookie(token: string): Promise<void> {
  (await cookies()).set(CUSTOMER_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: env.secureCookies, path: '/', maxAge: env.customerSessionTtlMin * 60,
  });
}
export async function clearSessionCookie(): Promise<void> {
  (await cookies()).set(CUSTOMER_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: env.secureCookies, path: '/', maxAge: 0 });
}

export async function findSession(db: Db, token: string | null, campaignId: string): Promise<CustomerSession | null> {
  if (!token) return null;
  const r = await db.query<{ id: string; campaign_id: string; customer_id: string | null }>(
    `SELECT id, campaign_id, customer_id FROM sessions
     WHERE token_hash = $1 AND campaign_id = $2 AND revoked_at IS NULL AND expires_at > now()`, [sha256(token), campaignId]);
  const s = r.rows[0];
  return s ? { id: s.id, campaignId: s.campaign_id, customerId: s.customer_id } : null;
}

export async function createSession(tx: Tx, campaignId: string, customerId: string | null): Promise<{ id: string; token: string }> {
  const id = newId();
  const token = newToken();
  await tx.query(
    `INSERT INTO sessions(id, token_hash, campaign_id, customer_id, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5))`, [id, sha256(token), campaignId, customerId, env.customerSessionTtlMin]);
  return { id, token };
}

export async function revokeSession(db: Db, sessionId: string): Promise<void> {
  await db.query(`UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, [sessionId]);
}

/** Verified owner session for this campaign, or 401. */
export async function requireVerified(campaignId: string, db: Db = pool()): Promise<CustomerSession & { customerId: string }> {
  const s = await findSession(db, await readSessionToken(), campaignId);
  if (!s || !s.customerId) throw fail(401, 'SESSION_EXPIRED');
  return s as CustomerSession & { customerId: string };
}
