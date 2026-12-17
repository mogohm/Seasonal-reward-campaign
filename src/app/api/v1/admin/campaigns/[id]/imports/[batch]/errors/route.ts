import { handler, uuidParam } from '@/server/http';
import { pool } from '@/server/db/pool';
import { requirePermission } from '@/server/auth/admin';
import { writeAudit } from '@/server/audit/audit';
import { errorRows } from '@/server/imports/service';
import { toCsv } from '@/lib/csv';

// Error report contains the raw rejected values, so it is permission-controlled, audited and formula-neutralised.
export const GET = handler(async (_req, { params, requestId }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'import.manage');
  const batch = uuidParam(params.batch);
  const rows = await errorRows(ctx.campaignId, batch);
  await writeAudit(pool(), { campaignId: ctx.campaignId, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: 'IMPORT_ERRORS_EXPORTED', entityType: 'import_batch', entityId: batch, changes: { rows: rows.length } });
  const csv = toCsv(['File #', 'Row', 'Brand ID', 'Registered Mobile', 'Chances', 'Status', 'Reasons'],
    rows.map((r) => [r.file_index + 1, r.row_no, r.brand_id ?? '', r.mobile_raw ?? '', r.chances_raw ?? '', r.status, r.reasons.join(' | ')]));
  return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="import-errors-${batch.slice(0, 8)}.csv"` } });
});
