import 'server-only';
import pg from 'pg';
import { env } from '../env';

// int8 → number (versions/counters are far below 2^53); numeric stays string.
pg.types.setTypeParser(20, (v) => Number(v));

export type Db = pg.Pool | pg.PoolClient;
export type Tx = pg.PoolClient;

const g = globalThis as unknown as { __srcPool?: pg.Pool };

export function pool(): pg.Pool {
  if (!g.__srcPool) {
    g.__srcPool = new pg.Pool({
      connectionString: env.databaseUrl, max: env.dbPoolMax,
      idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000,
      statement_timeout: 15_000, lock_timeout: 10_000,
      application_name: 'seasonal-reward',
    } as pg.PoolConfig);
    g.__srcPool.on('error', () => { /* idle client errors are surfaced on next checkout */ });
  }
  return g.__srcPool;
}

export async function closePool(): Promise<void> {
  if (g.__srcPool) { const p = g.__srcPool; g.__srcPool = undefined; await p.end(); }
}

/** Runs fn in one transaction. Any throw rolls back every mutation. */
export async function withTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch { /* connection already broken */ }
    throw e;
  } finally {
    client.release();
  }
}

export function pgCode(e: unknown): string | undefined {
  return typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : undefined;
}
