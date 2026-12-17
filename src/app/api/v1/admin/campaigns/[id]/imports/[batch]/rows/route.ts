import { handler, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { batchRows } from '@/server/imports/service';

const STATUSES = new Set(['NEW', 'UNCHANGED', 'DUPLICATE', 'INVALID', 'CONFLICT', 'IMPORTED']);
export const GET = handler(async (req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'import.manage');
  const s = new URL(req.url).searchParams.get('status');
  return { rows: await batchRows(ctx.campaignId, uuidParam(params.batch), s && STATUSES.has(s) ? s : null) };
});
