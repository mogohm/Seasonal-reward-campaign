import { z } from 'zod';
import { handler, readJson, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { commitImport } from '@/server/imports/service';

const Body = z.object({ previewVersion: z.number().int().min(0) }).strict();
export const POST = handler(async (req, { params, requestId }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'import.manage');
  const b = await readJson(req, Body);
  return commitImport(ctx, uuidParam(params.batch), b.previewVersion, requestId);
});
