import { z } from 'zod';
import { handler, readJson, uuidParam } from '@/server/http';
import { listAccess, requirePermission, upsertAdminWithGrants } from '@/server/auth/admin';
import { ROLES } from '@/server/auth/permissions';
import { reason } from '@/server/params';

export const GET = handler(async (_req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'grants.manage');
  return { admins: await listAccess(ctx.campaignId), roles: ROLES };
});

const Body = z.object({
  subject: z.string().trim().min(3).max(200), displayName: z.string().trim().max(120).nullable().optional(),
  password: z.string().min(12, 'Password must be at least 12 characters.').max(200).nullable().optional(),
  roles: z.array(z.enum(ROLES)).max(5), active: z.boolean().optional(), reason,
}).strict();
export const POST = handler(async (req, { params, requestId }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'grants.manage');
  return upsertAdminWithGrants(ctx, await readJson(req, Body), requestId);
});
