import { handler, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { listBatches } from '@/server/imports/service';

export const GET = handler(async (_req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'import.manage');
  return { batches: await listBatches(ctx.campaignId) };
});
