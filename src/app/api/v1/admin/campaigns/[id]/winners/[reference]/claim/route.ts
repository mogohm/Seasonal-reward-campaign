import { z } from 'zod';
import { handler, readJson, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { CLAIM_STATUSES, updateClaim } from '@/server/claims/service';
import { reason } from '@/server/params';

const Body = z.object({ status: z.enum(CLAIM_STATUSES), expectedVersion: z.number().int().min(1), reason }).strict();
export const PATCH = handler(async (req, { params, requestId }) => {
  const b = await readJson(req, Body);
  const ctx = await requirePermission(uuidParam(params.id), b.status === 'CANCELLED' ? 'claims.cancel' : 'claims.update');
  return updateClaim(ctx, (params.reference ?? '').slice(0, 40), b, requestId);
});
