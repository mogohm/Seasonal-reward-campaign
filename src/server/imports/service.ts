import 'server-only';
import { pool, withTx, type Db } from '../db/pool';
import { newId } from '../crypto';
import { env } from '../env';
import { ApiError, fail } from '../errors';
import { campaignById } from '../campaigns';
import { parseConfig } from '../settings/config';
import { writeAudit } from '../audit/audit';
import type { AdminCtx } from '../auth/admin';
import { batchChecksum, classifyAgainstExisting, ImportFileError, parseFile, suggestMapping, validateRows, type ExistingCustomer, type ImportRules, type Mapping, type ParsedFile } from './parse';

export interface Upload { filename: string; data: Buffer }

async function purgeExpired(db: Db): Promise<void> {
  await db.query(`UPDATE import_batches SET status = 'EXPIRED' WHERE status = 'PREVIEW' AND expires_at < now()`);
  await db.query(`DELETE FROM import_rows r USING import_batches b WHERE b.id = r.batch_id AND b.expires_at < now()`);
}

async function statsOf(db: Db, batchId: string): Promise<Record<string, number>> {
  const r = await db.query<{ status: string; n: number }>(`SELECT status, count(*)::int AS n FROM import_rows WHERE batch_id = $1 GROUP BY status`, [batchId]);
  const s: Record<string, number> = { NEW: 0, UNCHANGED: 0, DUPLICATE: 0, INVALID: 0, CONFLICT: 0, IMPORTED: 0 };
  for (const x of r.rows) s[x.status] = x.n;
  s.total = Object.values(s).reduce((a, b) => a + b, 0);
  return s;
}

/**
 * Step 1–3 of the wizard: parse + validate + compare with current data, store a short-lived preview batch.
 * Nothing touches customers/eligibilities here.
 */
export async function previewImport(ctx: AdminCtx, uploads: Upload[], mappingIn: Partial<Mapping> | null, requestId: string) {
  if (uploads.length === 0) throw new ApiError(422, 'VALIDATION', 'Select at least one file.');
  if (uploads.length > env.importMaxFiles) throw new ApiError(422, 'TOO_MANY_FILES', `At most ${env.importMaxFiles} files per batch.`);
  for (const u of uploads) if (u.data.length > env.importMaxFileBytes) throw new ApiError(413, 'FILE_TOO_LARGE', `File exceeds ${env.importMaxFileBytes} bytes.`);

  const files: ParsedFile[] = [];
  try { for (const u of uploads) files.push(await parseFile(u.filename, u.data, env.importMaxRows)); }
  catch (e) { if (e instanceof ImportFileError) throw new ApiError(422, e.code, e.message); throw e; }
  if (new Set(files.map((f) => f.hash)).size !== files.length) throw new ApiError(422, 'DUPLICATE_FILE', 'The same file was selected twice.');
  if (files.reduce((n, f) => n + f.rows.length, 0) > env.importMaxRows) throw new ApiError(422, 'TOO_MANY_ROWS', `More than ${env.importMaxRows} rows in this batch.`);

  const fileInfo = files.map((f) => ({ filename: f.filename, headers: f.headers, rowCount: f.rows.length }));
  const common = files[0]!.headers.filter((h) => h && files.every((f) => f.headers.includes(h)));
  const suggested = suggestMapping(common);
  const noIdColumn = mappingIn?.brandId === null; // explicit choice: only phone-only campaigns accept it (checked below)
  const mapping = { brandId: noIdColumn ? null : (mappingIn?.brandId ?? suggested.brandId), mobile: mappingIn?.mobile ?? suggested.mobile, chances: mappingIn?.chances === undefined ? (suggested.chances ?? null) : mappingIn.chances,
    nickname: mappingIn?.nickname === undefined ? (suggested.nickname ?? null) : mappingIn.nickname };
  const mapped = (h: string | null | undefined) => h === null || (typeof h === 'string' && common.includes(h));
  if ((!mapping.brandId && !noIdColumn) || !mapping.mobile || !mapped(mapping.brandId) || !mapped(mapping.mobile) || !mapped(mapping.chances) || !mapped(mapping.nickname)) {
    return { needsMapping: true as const, files: fileInfo, commonHeaders: common, suggested };
  }
  const finalMapping: Mapping = { brandId: mapping.brandId ?? null, mobile: mapping.mobile, chances: mapping.chances ?? null, nickname: mapping.nickname ?? null };

  return withTx(async (tx) => {
    const c = await campaignById(tx, ctx.campaignId);
    if (!c) throw fail(404, 'NOT_FOUND');
    await purgeExpired(tx);
    const cfg = parseConfig(c.config);
    if (finalMapping.brandId === null && cfg.verifyBy !== 'PHONE') throw new ApiError(422, 'ID_COLUMN_REQUIRED', 'This campaign needs an ID column.');
    const rules: ImportRules = {
      defaultChances: cfg.defaultChances ?? null, allowZeroChances: cfg.importPolicy?.allowZeroChances ?? false,
      sameMobileMultipleIds: cfg.importPolicy?.sameMobileMultipleIds ?? 'CONFLICT', maxChances: 1000, requireNickname: cfg.verifyBy === 'NICKNAME', phoneOnly: cfg.verifyBy === 'PHONE',
    };
    const rows = validateRows(files, finalMapping, rules);
    const fresh = rows.filter((r) => r.status === 'NEW');
    const ex = await tx.query<{ brand_id: string; normalized_mobile: string; total_chances: number | null }>(
      `SELECT c.brand_id, c.normalized_mobile, e.total_chances FROM customers c
       LEFT JOIN eligibilities e ON e.customer_id = c.id AND e.campaign_id = $1 WHERE c.brand_id = ANY($2::text[])`, [c.id, fresh.map((r) => r.brandId)]);
    const existing = new Map<string, ExistingCustomer>(ex.rows.map((r) => [r.brand_id, { mobile: r.normalized_mobile, total: r.total_chances }]));
    const mo = await tx.query<{ normalized_mobile: string; brand_id: string; member: boolean }>(
      `SELECT cu.normalized_mobile, cu.brand_id, (e.customer_id IS NOT NULL) AS member FROM customers cu
       LEFT JOIN eligibilities e ON e.customer_id = cu.id AND e.campaign_id = $2 WHERE cu.normalized_mobile = ANY($1::text[])`, [fresh.map((r) => r.normalizedMobile), c.id]);
    const memberPhones = new Set(mo.rows.filter((r) => r.member).map((r) => r.normalized_mobile));
    const owners = new Map<string, Set<string>>();
    for (const r of mo.rows) owners.set(r.normalized_mobile, (owners.get(r.normalized_mobile) ?? new Set()).add(r.brand_id));
    classifyAgainstExisting(rows, existing, owners, rules, memberPhones);

    const checksum = batchChecksum(c.id, files);
    const prior = (await tx.query<{ id: string; status: string; stats: Record<string, number>; committed_at: Date | null }>(
      `SELECT id, status, stats, committed_at FROM import_batches WHERE campaign_id = $1 AND checksum = $2 FOR UPDATE`, [c.id, checksum])).rows[0];
    if (prior?.status === 'COMMITTED') {
      // Same file set re-uploaded after commit: idempotent, nothing to do, no rights added (T23).
      return { needsMapping: false as const, alreadyImported: true, batchId: prior.id, previewVersion: 0, stats: prior.stats, files: fileInfo, mapping: finalMapping, committedAt: prior.committed_at };
    }
    let batchId = prior?.id;
    let previewVersion = 1;
    if (batchId) {
      await tx.query(`DELETE FROM import_rows WHERE batch_id = $1`, [batchId]);
      await tx.query(`DELETE FROM import_files WHERE batch_id = $1`, [batchId]);
      const u = await tx.query<{ preview_version: number }>(
        `UPDATE import_batches SET status = 'PREVIEW', admin_id = $2, mapping = $3, created_at = now(), expires_at = now() + make_interval(mins => $4), preview_version = preview_version + 1
         WHERE id = $1 RETURNING preview_version`, [batchId, ctx.admin.id, JSON.stringify(finalMapping), env.importPreviewTtlMin]);
      previewVersion = u.rows[0]!.preview_version;
    } else {
      batchId = newId();
      await tx.query(`INSERT INTO import_batches(id, campaign_id, admin_id, checksum, mapping, status, expires_at) VALUES ($1,$2,$3,$4,$5,'PREVIEW', now() + make_interval(mins => $6))`,
        [batchId, c.id, ctx.admin.id, checksum, JSON.stringify(finalMapping), env.importPreviewTtlMin]);
    }
    for (const f of files) await tx.query(`INSERT INTO import_files(id, batch_id, filename, file_hash, row_count) VALUES ($1,$2,$3,$4,$5)`, [newId(), batchId, f.filename, f.hash, f.rows.length]);
    await tx.query(
      `INSERT INTO import_rows(batch_id, seq, file_index, row_no, brand_id, mobile_raw, normalized_mobile, chances, chances_raw, status, reasons, nickname)
       SELECT $1, * FROM unnest($2::int[], $3::int[], $4::int[], $5::text[], $6::text[], $7::text[], $8::int[], $9::text[], $10::text[], $11::jsonb[], $12::text[])`,
      [batchId, rows.map((_, i) => i + 1), rows.map((r) => r.fileIndex), rows.map((r) => r.rowNo), rows.map((r) => r.brandId), rows.map((r) => r.mobileRaw),
        rows.map((r) => r.normalizedMobile), rows.map((r) => r.chances), rows.map((r) => r.chancesRaw), rows.map((r) => r.status), rows.map((r) => JSON.stringify(r.reasons)), rows.map((r) => r.nickname ?? null)]);
    const stats = await statsOf(tx, batchId);
    await tx.query(`UPDATE import_batches SET stats = $2 WHERE id = $1`, [batchId, JSON.stringify(stats)]);
    await writeAudit(tx, { campaignId: c.id, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: 'IMPORT_PREVIEWED', entityType: 'import_batch', entityId: batchId,
      changes: { files: files.map((f) => ({ filename: f.filename, rows: f.rows.length })), stats } });
    return { needsMapping: false as const, alreadyImported: false, batchId, previewVersion, stats, files: fileInfo, mapping: finalMapping, committedAt: null };
  });
}

/**
 * Commit revalidates against CURRENT data under the campaign lock. It only ever INSERTs new customers and new
 * eligibilities; it never updates total_chances, used_chances or history (T23/T24/T25). Re-running is a no-op.
 */
export async function commitImport(ctx: AdminCtx, batchId: string, previewVersion: number, requestId: string) {
  return withTx(async (tx) => {
    const c = await campaignById(tx, ctx.campaignId, true);
    if (!c) throw fail(404, 'NOT_FOUND');
    const b = (await tx.query<{ id: string; status: string; stats: Record<string, number>; preview_version: number; expired: boolean }>(
      `SELECT id, status, stats, preview_version, expires_at < now() AS expired FROM import_batches WHERE id = $1 AND campaign_id = $2 FOR UPDATE`, [batchId, c.id])).rows[0];
    if (!b) throw fail(404, 'NOT_FOUND');
    if (b.status === 'COMMITTED') return { batchId, stats: b.stats, alreadyCommitted: true };
    if (b.status !== 'PREVIEW' || b.expired) throw new ApiError(409, 'PREVIEW_EXPIRED', 'This preview has expired. Upload the files again.');
    if (b.preview_version !== previewVersion) throw new ApiError(409, 'VERSION_CONFLICT', 'The preview changed. Review it again before confirming.');
    const policy = parseConfig(c.config).importPolicy?.sameMobileMultipleIds ?? 'CONFLICT';
    const phoneOnly = parseConfig(c.config).verifyBy === 'PHONE';

    await tx.query(
      `UPDATE import_rows r SET status = 'CONFLICT', reasons = r.reasons || '["PHONE_MISMATCH_EXISTING"]'::jsonb FROM customers cu
       WHERE r.batch_id = $1 AND r.status = 'NEW' AND cu.brand_id = r.brand_id AND cu.normalized_mobile <> r.normalized_mobile`, [batchId]);
    await tx.query(
      `UPDATE import_rows r SET status = CASE WHEN e.total_chances = r.chances THEN 'UNCHANGED' ELSE 'CONFLICT' END,
              reasons = r.reasons || CASE WHEN e.total_chances = r.chances THEN '["ALREADY_IMPORTED"]'::jsonb ELSE '["CHANCES_DIFFER_EXISTING"]'::jsonb END
       FROM customers cu JOIN eligibilities e ON e.customer_id = cu.id AND e.campaign_id = $2
       WHERE r.batch_id = $1 AND r.status = 'NEW' AND cu.brand_id = r.brand_id`, [batchId, c.id]);
    if (phoneOnly) {
      // The phone is the member: already in this campaign under another ID → nothing to add.
      await tx.query(
        `UPDATE import_rows r SET status = 'UNCHANGED', reasons = r.reasons || '["PHONE_ALREADY_MEMBER"]'::jsonb
         WHERE r.batch_id = $1 AND r.status = 'NEW' AND EXISTS (SELECT 1 FROM customers cu JOIN eligibilities e ON e.customer_id = cu.id AND e.campaign_id = $2
                                                              WHERE cu.normalized_mobile = r.normalized_mobile AND cu.brand_id <> r.brand_id)`, [batchId, c.id]);
    }
    if (policy === 'CONFLICT') {
      await tx.query(
        `UPDATE import_rows r SET status = 'CONFLICT', reasons = r.reasons || '["SAME_MOBILE_MULTIPLE_IDS"]'::jsonb
         WHERE r.batch_id = $1 AND r.status = 'NEW' AND EXISTS (SELECT 1 FROM customers cu WHERE cu.normalized_mobile = r.normalized_mobile AND cu.brand_id <> r.brand_id)`, [batchId]);
    }
    // Nickname: a member who already has one keeps it; a different value in the file goes to conflict review, never overwritten.
    await tx.query(
      `UPDATE import_rows r SET status = 'CONFLICT', reasons = r.reasons || '["NICKNAME_DIFFERS_EXISTING"]'::jsonb FROM customers cu
       WHERE r.batch_id = $1 AND r.status IN ('NEW','UNCHANGED') AND r.nickname IS NOT NULL AND cu.brand_id = r.brand_id AND cu.nickname IS NOT NULL AND cu.nickname <> r.nickname`, [batchId]);
    await tx.query(
      `UPDATE customers cu SET nickname = r.nickname FROM import_rows r
       WHERE r.batch_id = $1 AND r.status IN ('NEW','UNCHANGED') AND r.nickname IS NOT NULL AND cu.brand_id = r.brand_id AND cu.normalized_mobile = r.normalized_mobile AND cu.nickname IS NULL`, [batchId]);
    await tx.query(
      `INSERT INTO customers(id, brand_id, normalized_mobile, nickname, source)
       SELECT gen_random_uuid(), r.brand_id, r.normalized_mobile, r.nickname, $2::text FROM import_rows r WHERE r.batch_id = $1::uuid AND r.status = 'NEW'
       ON CONFLICT (brand_id) DO NOTHING`, [batchId, `import:${batchId}`]);
    await tx.query(
      `INSERT INTO eligibilities(campaign_id, customer_id, total_chances)
       SELECT $2, cu.id, r.chances FROM import_rows r JOIN customers cu ON cu.brand_id = r.brand_id AND cu.normalized_mobile = r.normalized_mobile
       WHERE r.batch_id = $1 AND r.status = 'NEW' ON CONFLICT (campaign_id, customer_id) DO NOTHING`, [batchId, c.id]);
    await tx.query(`UPDATE import_rows SET status = 'IMPORTED' WHERE batch_id = $1 AND status = 'NEW'`, [batchId]);
    const stats = await statsOf(tx, batchId);
    await tx.query(`UPDATE import_batches SET status = 'COMMITTED', committed_at = now(), stats = $2 WHERE id = $1`, [batchId, JSON.stringify(stats)]);
    // Data minimisation: rows that need no follow-up lose their PII immediately; error rows stay until the preview TTL for the error report.
    await tx.query(`UPDATE import_rows SET brand_id = NULL, mobile_raw = NULL, normalized_mobile = NULL, nickname = NULL WHERE batch_id = $1 AND status IN ('IMPORTED','UNCHANGED','DUPLICATE')`, [batchId]);
    await writeAudit(tx, { campaignId: c.id, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: 'IMPORT_COMMITTED', entityType: 'import_batch', entityId: batchId, changes: { stats } });
    return { batchId, stats, alreadyCommitted: false };
  });
}

export async function listBatches(campaignId: string) {
  await purgeExpired(pool());
  const r = await pool().query(
    `SELECT b.id, b.status, b.stats, b.created_at AS "createdAt", b.committed_at AS "committedAt", b.preview_version AS "previewVersion", u.auth_subject AS actor,
            COALESCE((SELECT json_agg(json_build_object('filename', f.filename, 'rowCount', f.row_count)) FROM import_files f WHERE f.batch_id = b.id), '[]') AS files
     FROM import_batches b JOIN admin_users u ON u.id = b.admin_id WHERE b.campaign_id = $1 ORDER BY b.created_at DESC LIMIT 100`, [campaignId]);
  return r.rows;
}

export async function batchRows(campaignId: string, batchId: string, status: string | null, limit = 200) {
  const r = await pool().query(
    `SELECT r.seq, r.file_index AS "fileIndex", r.row_no AS "rowNo", r.brand_id AS "brandId", r.mobile_raw AS "mobileRaw", r.chances, r.chances_raw AS "chancesRaw", r.status, r.reasons
     FROM import_rows r JOIN import_batches b ON b.id = r.batch_id
     WHERE b.id = $1 AND b.campaign_id = $2 AND ($3::text IS NULL OR r.status = $3) ORDER BY r.seq LIMIT $4`, [batchId, campaignId, status, limit]);
  return r.rows;
}

export async function errorRows(campaignId: string, batchId: string) {
  const b = await pool().query(`SELECT 1 FROM import_batches WHERE id = $1 AND campaign_id = $2`, [batchId, campaignId]);
  if (!b.rowCount) throw fail(404, 'NOT_FOUND');
  const r = await pool().query<{ file_index: number; row_no: number; brand_id: string | null; mobile_raw: string | null; chances_raw: string | null; status: string; reasons: string[] }>(
    `SELECT file_index, row_no, brand_id, mobile_raw, chances_raw, status, reasons FROM import_rows WHERE batch_id = $1 AND status IN ('INVALID','CONFLICT') ORDER BY seq`, [batchId]);
  return r.rows;
}
