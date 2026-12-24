import 'server-only';
import ExcelJS from 'exceljs';
import { pool, withTx } from '../db/pool';
import { newId } from '../crypto';
import { ApiError, fail } from '../errors';
import { writeAudit } from '../audit/audit';
import { has, type AdminCtx } from '../auth/admin';
import { neutralizeFormula, toCsv } from '@/lib/csv';
import { cleanBrandId, maskBrandId, maskMobile, normalizeMobile } from '@/lib/phone';

export const CLAIM_STATUSES = ['PENDING', 'CLAIMED', 'DELIVERED', 'CANCELLED'] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/**
 * Proposed claim SOP (D08 pending): PENDING → CLAIMED → DELIVERED, PENDING → DELIVERED allowed.
 * CANCELLED is reachable from any non-final state, OWNER only, reason mandatory. No transition ever returns
 * stock or a chance. DELIVERED and CANCELLED are final.
 */
const TRANSITIONS: Record<string, ClaimStatus[]> = { PENDING: ['CLAIMED', 'DELIVERED', 'CANCELLED'], CLAIMED: ['DELIVERED', 'CANCELLED'], DELIVERED: [], CANCELLED: [] };
export const canTransition = (from: string, to: string): boolean => (TRANSITIONS[from] ?? []).includes(to as ClaimStatus);

export interface WinnerFilters { q?: string | null; status?: string | null; rewardId?: string | null; from?: string | null; to?: string | null; cursor?: string | null; limit?: number }

interface WinnerRow { reference_id: string; brand_id: string; normalized_mobile: string; outcome: string; claim_status: string; reward_id: string | null; reward_name: string | null; display_value: string | null; chance_no: number; created_at: Date; version: number; nickname: string | null }

async function queryWinners(campaignId: string, f: WinnerFilters, limit: number) {
  const q = f.q?.trim() || null;
  const ref = q ? q.toUpperCase() : null;
  const cursor = f.cursor && /^\d{4}-.*\|[0-9a-f-]{36}$/.test(f.cursor) ? f.cursor.split('|') : null;
  return pool().query<WinnerRow & { id: string; cur: string }>(
    `SELECT d.id, d.reference_id, cu.brand_id, cu.normalized_mobile, cu.nickname, d.outcome, d.claim_status, d.reward_id, d.reward_snapshot->>'name' AS reward_name,
            d.reward_snapshot->>'displayValue' AS display_value, d.chance_no, d.created_at, d.version, to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cur
     FROM draws d JOIN customers cu ON cu.id = d.customer_id
     WHERE d.campaign_id = $1
       AND (NOT $2::boolean OR d.reference_id = $3::text OR cu.brand_id = $4::text OR cu.normalized_mobile = $5::text)
       AND ($6::text IS NULL OR d.claim_status = $6) AND ($7::uuid IS NULL OR d.reward_id = $7)
       AND ($8::timestamptz IS NULL OR d.created_at >= $8) AND ($9::timestamptz IS NULL OR d.created_at < $9)
       AND ($10::timestamptz IS NULL OR (d.created_at, d.id) < ($10, $11::uuid))
     ORDER BY d.created_at DESC, d.id DESC LIMIT $12`,
    [campaignId, q !== null, ref, q ? cleanBrandId(q) : null, q ? normalizeMobile(q) : null,
      f.status || null, f.rewardId || null, f.from || null, f.to || null, cursor?.[0] ?? null, cursor?.[1] ?? null, limit]);
}

export async function listWinners(ctx: AdminCtx, f: WinnerFilters) {
  const full = has(ctx, 'winners.pii');
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 100);
  const r = await queryWinners(ctx.campaignId, f, limit + 1);
  const page = r.rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    masked: true, // the list is always masked; full values appear only in the audited detail view
    canSeeDetailPii: full,
    items: page.map((x) => ({ reference: x.reference_id, brandId: maskBrandId(x.brand_id), mobile: maskMobile(x.normalized_mobile),
      // The nickname is the name the member typed; shown only to roles that may see winner details in full.
      nickname: full ? x.nickname : null, outcome: x.outcome, claimStatus: x.claim_status,
      rewardId: x.reward_id, rewardName: x.reward_name, displayValue: x.display_value, chanceNo: x.chance_no, createdAt: x.created_at, version: x.version })),
    nextCursor: r.rows.length > limit && last ? `${last.cur}|${last.id}` : null,
  };
}

/** CS verification view: the record comes from the database by reference — a screenshot is never proof (T31). */
export async function winnerDetail(ctx: AdminCtx, reference: string) {
  const full = has(ctx, 'winners.pii');
  const r = await pool().query(
    `SELECT d.id, d.reference_id, cu.brand_id, cu.normalized_mobile, cu.nickname, d.outcome, d.claim_status, d.reward_snapshot, d.chance_no, d.gift_no, d.created_at, d.version, d.config_version
     FROM draws d JOIN customers cu ON cu.id = d.customer_id WHERE d.campaign_id = $1 AND d.reference_id = $2`, [ctx.campaignId, reference.trim().toUpperCase()]);
  const x = r.rows[0];
  if (!x) throw fail(404, 'NOT_FOUND');
  const h = await pool().query(
    `SELECT h.old_status AS "from", h.new_status AS "to", h.reason, h.created_at AS "at", u.auth_subject AS actor
     FROM claims_history h JOIN admin_users u ON u.id = h.admin_id WHERE h.draw_id = $1 ORDER BY h.created_at`, [x.id]);
  await writeAudit(pool(), { campaignId: ctx.campaignId, adminId: ctx.admin.id, roles: ctx.roles, action: full ? 'WINNER_PII_VIEWED' : 'WINNER_VIEWED', entityType: 'draw', entityId: x.reference_id });
  return {
    masked: !full, reference: x.reference_id, brandId: full ? x.brand_id : maskBrandId(x.brand_id), mobile: full ? x.normalized_mobile : maskMobile(x.normalized_mobile), nickname: full ? (x.nickname as string | null) : null,
    outcome: x.outcome, claimStatus: x.claim_status, reward: x.outcome === 'COUPON' ? { name: x.reward_snapshot.name, displayValue: x.reward_snapshot.displayValue, conditions: x.reward_snapshot.conditions } : null,
    termsVersion: x.reward_snapshot.termsVersion ?? null, chanceNo: x.chance_no, createdAt: x.created_at, version: x.version, configVersion: x.config_version,
    allowedTransitions: (TRANSITIONS[x.claim_status] ?? []).filter((t) => (t === 'CANCELLED' ? has(ctx, 'claims.cancel') : has(ctx, 'claims.update'))),
    history: h.rows,
  };
}

/** One transaction, row lock + expected version: concurrent CS clicks produce exactly one fulfilment record (T29). */
export async function updateClaim(ctx: AdminCtx, reference: string, input: { status: ClaimStatus; expectedVersion: number; reason: string }, requestId: string) {
  if (input.status === 'CANCELLED' && !has(ctx, 'claims.cancel')) throw new ApiError(403, 'FORBIDDEN', 'Only an owner can cancel a claim.');
  return withTx(async (tx) => {
    const d = (await tx.query<{ id: string; claim_status: string; version: number; outcome: string }>(
      `SELECT id, claim_status, version, outcome FROM draws WHERE campaign_id = $1 AND reference_id = $2 FOR UPDATE`, [ctx.campaignId, reference.trim().toUpperCase()])).rows[0];
    if (!d) throw fail(404, 'NOT_FOUND');
    if (d.version !== input.expectedVersion) throw new ApiError(409, 'VERSION_CONFLICT', 'This claim was updated by someone else. Reload before acting.', { currentVersion: d.version, currentStatus: d.claim_status });
    if (d.outcome !== 'COUPON' || !canTransition(d.claim_status, input.status)) throw new ApiError(409, 'INVALID_TRANSITION', `Cannot change ${d.claim_status} to ${input.status}.`);
    await tx.query(`UPDATE draws SET claim_status = $2, version = version + 1 WHERE id = $1`, [d.id, input.status]);
    await tx.query(`INSERT INTO claims_history(id, draw_id, admin_id, old_status, new_status, reason) VALUES ($1,$2,$3,$4,$5,$6)`, [newId(), d.id, ctx.admin.id, d.claim_status, input.status, input.reason]);
    // Deliberately no stock or chance refund on any transition, including CANCELLED (T30).
    await writeAudit(tx, { campaignId: ctx.campaignId, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: 'CLAIM_STATUS_CHANGED', entityType: 'draw', entityId: reference.trim().toUpperCase(),
      changes: { from: d.claim_status, to: input.status, version: d.version + 1 }, reason: input.reason });
    return { reference, claimStatus: input.status, version: d.version + 1 };
  });
}

const EXPORT_MAX = 50_000;
/** PII export: requires export.pii (EXPORTER + base read role), is audited, and every cell is formula-neutralised. */
/** Column order of the marketing team's collection sheet ("ลิงก์สำหรับเก็บข้อมูลหลังสุ่ม"), so an export can be pasted straight into it. */
export const SHEET_HEADERS = ['วันที่เวลาที่สุ่มได้', 'Brand ID', 'Phone no.', 'Nick name N8', 'รายละเอียดรางวัล (บาท)'] as const;
export const bangkokStamp = (d: Date): string => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');

export async function exportWinners(ctx: AdminCtx, f: WinnerFilters, format: 'csv' | 'xlsx', requestId: string, layout: 'full' | 'sheet' = 'full'): Promise<{ body: Buffer; contentType: string; filename: string }> {
  const r = await queryWinners(ctx.campaignId, { ...f, cursor: null }, EXPORT_MAX);
  const sheet = layout === 'sheet';
  const headers = sheet ? [...SHEET_HEADERS] : ['Reference', 'Brand ID', 'Registered Mobile', 'Nickname', 'Outcome', 'Reward', 'Value', 'Claim status', 'Chance no', 'Drawn at (UTC)'];
  const rows = sheet
    // Oldest first, Thai time, one row per draw. A draw without a prize is listed too (the sheet collects every draw).
    ? [...r.rows].reverse().map((x) => [bangkokStamp(x.created_at), x.brand_id, x.normalized_mobile, x.nickname ?? '', x.outcome === 'COUPON' ? (x.display_value ?? '') : 'ไม่ได้รับรางวัล'])
    : r.rows.map((x) => [x.reference_id, x.brand_id, x.normalized_mobile, x.nickname ?? '', x.outcome, x.reward_name ?? '', x.display_value ?? '', x.claim_status, String(x.chance_no), x.created_at.toISOString()]);
  await writeAudit(pool(), { campaignId: ctx.campaignId, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: 'WINNERS_EXPORTED', entityType: 'export', changes: { rows: rows.length, format, layout, filters: { status: f.status ?? null, rewardId: f.rewardId ?? null, from: f.from ?? null, to: f.to ?? null, hasQuery: Boolean(f.q) } } });
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === 'csv') return { body: Buffer.from(toCsv(headers, rows), 'utf8'), contentType: 'text/csv; charset=utf-8', filename: `${sheet ? 'draw-sheet' : 'winners'}-${stamp}.csv` };
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Winners');
  ws.addRow(headers);
  for (const row of rows) {
    const added = ws.addRow(row.map((v) => neutralizeFormula(v)));
    added.eachCell((cell) => { cell.numFmt = '@'; }); // force text: keeps leading zeros, never evaluated
  }
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((c) => { c.width = 22; });
  return { body: Buffer.from(await wb.xlsx.writeBuffer()), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', filename: `${sheet ? 'draw-sheet' : 'winners'}-${stamp}.xlsx` };
}
