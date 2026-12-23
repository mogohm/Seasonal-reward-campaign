import { handler, uuidParam } from '@/server/http';
import { pool } from '@/server/db/pool';
import { fail } from '@/server/errors';
import { requirePermission } from '@/server/auth/admin';
import { campaignById } from '@/server/campaigns';
import { parseConfig } from '@/server/settings/config';
import { resendSheetOutbox, sheetSyncStatus } from '@/server/sheets/sync';

// The rows carry full phone numbers, so both reading the status and sending need the export permission.
async function enabledFor(campaignId: string): Promise<boolean> {
  const c = await campaignById(pool(), campaignId);
  if (!c) throw fail(404, 'NOT_FOUND');
  return parseConfig(c.config).sheetSync === true;
}

export const GET = handler(async (_req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'export.pii');
  return sheetSyncStatus(ctx.campaignId, await enabledFor(ctx.campaignId));
});

export const POST = handler(async (_req, { params, requestId }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'export.pii');
  const enabled = await enabledFor(ctx.campaignId);
  const run = await resendSheetOutbox(ctx, requestId);
  return { ...run, status: await sheetSyncStatus(ctx.campaignId, enabled) };
});
