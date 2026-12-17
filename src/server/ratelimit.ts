import 'server-only';
import crypto from 'node:crypto';
import { pool } from './db/pool';
import { fail } from './errors';
import { keyedHash } from './crypto';

/**
 * Fixed-window limiter stored in PostgreSQL so every app instance shares it (no process memory).
 * Bucket names are keyed hashes — raw IPs, session ids and customer identifiers are never stored.
 */
export async function hit(purpose: string, value: string, max: number, windowSec: number): Promise<{ allowed: boolean; hits: number }> {
  if (max <= 0) return { allowed: true, hits: 0 };
  const bucket = keyedHash(purpose, value);
  const r = await pool().query<{ hits: number }>(
    `INSERT INTO rate_limits(bucket, window_start, hits)
     VALUES ($1, to_timestamp(floor(extract(epoch FROM now()) / $2) * $2), 1)
     ON CONFLICT (bucket, window_start) DO UPDATE SET hits = rate_limits.hits + 1
     RETURNING hits`, [bucket, windowSec]);
  if (crypto.randomInt(100) === 0) void pool().query(`DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'`).catch(() => {});
  const hits = r.rows[0]?.hits ?? 1;
  return { allowed: hits <= max, hits };
}

export async function enforce(purpose: string, value: string, max: number, windowSec: number): Promise<void> {
  const r = await hit(purpose, value, max, windowSec);
  if (!r.allowed) throw fail(429, 'RATE_LIMITED');
}
