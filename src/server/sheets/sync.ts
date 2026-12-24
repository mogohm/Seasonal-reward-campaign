import 'server-only';
import { pool, withTx } from '../db/pool';
import { env } from '../env';
import { writeAudit } from '../audit/audit';
import type { AdminCtx } from '../auth/admin';
import { neutralizeFormula } from '@/lib/csv';
import { SHEET_HEADERS, bangkokStamp } from '../claims/service';

// Sends queued draws to the marketing collection sheet through a Google Apps Script web app owned by the sheet's
// owner (docs/21). The website never holds Google credentials: it only knows the web-app address and a shared
// secret, both from the server environment. With no address configured nothing leaves the server and rows stay queued.
// The database stays the record of truth; the sheet is a copy. Delivery is at-least-once: a row whose answer was
// lost is sent again, so the script ignores a reference it has already stored.
const BATCH = 50;
const TIMEOUT_MS = 8000;

export interface SheetSyncStatus { enabled: boolean; configured: boolean; pending: number; sent: number; failedAttempts: number; lastError: string | null; lastSentAt: string | null }

export async function sheetSyncStatus(campaignId: string, enabled: boolean): Promise<SheetSyncStatus> {
  const r = await pool().query<{ pending: number; sent: number; failed: number; last_error: string | null; last_sent: Date | null }>(
    `SELECT count(*) FILTER (WHERE status = 'PENDING')::int AS pending, count(*) FILTER (WHERE status = 'SENT')::int AS sent,
            count(*) FILTER (WHERE status = 'PENDING' AND attempts > 0)::int AS failed,
            (SELECT last_error FROM sheet_outbox WHERE campaign_id = $1 AND status = 'PENDING' AND last_error IS NOT NULL ORDER BY created_at LIMIT 1) AS last_error,
            max(sent_at) AS last_sent
     FROM sheet_outbox WHERE campaign_id = $1`, [campaignId]);
  const x = r.rows[0]!;
  return { enabled, configured: env.sheetWebhook !== null, pending: x.pending, sent: x.sent, failedAttempts: x.failed, lastError: x.last_error, lastSentAt: x.last_sent?.toISOString() ?? null };
}

/**
 * Sends up to one batch of queued rows. Rows are locked for the duration (SKIP LOCKED), so two senders never
 * send the same row at the same time. Errors are stored as a short code only: no personal data in logs.
 */
export async function flushSheetOutbox(campaignId: string, fetcher: typeof fetch = fetch): Promise<{ configured: boolean; sent: number; failed: number }> {
  const hook = env.sheetWebhook;
  if (!hook) return { configured: false, sent: 0, failed: 0 };
  return withTx(async (tx) => {
    const q = await tx.query<{ draw_id: string; reference_id: string; created_at: Date; brand_id: string; normalized_mobile: string; nickname: string | null; outcome: string; display_value: string | null }>(
      `SELECT o.draw_id, d.reference_id, d.created_at, cu.brand_id, cu.normalized_mobile, cu.nickname, d.outcome, d.reward_snapshot->>'displayValue' AS display_value
       FROM sheet_outbox o JOIN draws d ON d.id = o.draw_id JOIN customers cu ON cu.id = d.customer_id
       WHERE o.campaign_id = $1 AND o.status = 'PENDING' ORDER BY o.created_at, o.draw_id LIMIT ${BATCH} FOR UPDATE OF o SKIP LOCKED`, [campaignId]);
    if (!q.rowCount) return { configured: true, sent: 0, failed: 0 };
    const ids = q.rows.map((x) => x.draw_id);
    // Same five columns as the sheet (and as the "sheet layout" export), plus the reference for de-duplication.
    const rows = q.rows.map((x) => ({
      reference: x.reference_id,
      cells: [bangkokStamp(x.created_at), x.brand_id, x.normalized_mobile, x.nickname ?? '', x.outcome === 'COUPON' ? (x.display_value ?? '') : 'ไม่ได้รับรางวัล'].map((v) => neutralizeFormula(v)),
    }));
    let error: string | null = null;
    try {
      const res = await fetcher(hook.url, {
        method: 'POST', redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: hook.secret, headers: SHEET_HEADERS, rows }),
      });
      if (!res.ok) error = `HTTP_${res.status}`;
      else {
        const body = await res.json().catch(() => null) as { ok?: boolean } | null;
        if (!body || body.ok !== true) error = 'BAD_ANSWER';
      }
    } catch (e) {
      error = (e as Error)?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK';
    }
    if (error) {
      await tx.query(`UPDATE sheet_outbox SET attempts = attempts + 1, last_error = $2 WHERE draw_id = ANY($1::uuid[])`, [ids, error]);
      return { configured: true, sent: 0, failed: ids.length };
    }
    await tx.query(`UPDATE sheet_outbox SET status = 'SENT', sent_at = now(), attempts = attempts + 1, last_error = NULL WHERE draw_id = ANY($1::uuid[])`, [ids]);
    return { configured: true, sent: ids.length, failed: 0 };
  });
}

/**
 * Used after a draw. At most one sender runs per server instance and campaign: under load a sender per draw would
 * each hold a database connection for the seconds the sheet takes to answer. A draw that arrives while a sender is
 * running asks for one more pass, so its row is picked up as soon as the current batch is done.
 */
const senders = new Map<string, { again: boolean }>();
export function flushSheetOutboxSoon(campaignId: string): Promise<void> {
  const running = senders.get(campaignId);
  if (running) { running.again = true; return Promise.resolve(); }
  const state = { again: false };
  senders.set(campaignId, state);
  return (async () => {
    try {
      for (let pass = 0; pass < 20; pass++) {
        state.again = false;
        const r = await flushSheetOutbox(campaignId);
        if (!r.configured || r.failed > 0 || (r.sent === 0 && !state.again)) break;
      }
    } catch { /* rows stay queued for the next draw or the admin "send now" button */ }
    finally { senders.delete(campaignId); }
  })();
}

/** Admin "send now": drains the queue batch by batch (bounded) and records who did it. */
export async function resendSheetOutbox(ctx: AdminCtx, requestId: string): Promise<{ configured: boolean; sent: number; failed: number }> {
  let sent = 0, failed = 0, configured = true;
  for (let i = 0; i < 40; i++) {
    const r = await flushSheetOutbox(ctx.campaignId);
    configured = r.configured; sent += r.sent; failed += r.failed;
    if (!r.configured || r.failed > 0 || r.sent === 0) break;
  }
  await writeAudit(pool(), { campaignId: ctx.campaignId, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: 'SHEET_SYNC_RUN', entityType: 'export', changes: { configured, sent, failed } });
  return { configured, sent, failed };
}
