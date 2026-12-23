import { handler, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { exportWinners } from '@/server/claims/service';
import { winnerFilters } from '@/server/claims/filters';

export const GET = handler(async (req, { params, requestId }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'export.pii');
  const q = new URL(req.url).searchParams;
  const out = await exportWinners(ctx, winnerFilters(q), q.get('format') === 'csv' ? 'csv' : 'xlsx', requestId, q.get('layout') === 'sheet' ? 'sheet' : 'full');
  return new Response(new Uint8Array(out.body), { headers: { 'Content-Type': out.contentType, 'Content-Disposition': `attachment; filename="${out.filename}"` } });
});
