import { z } from 'zod';
import { handler, readJson, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { adjustEligibility } from '@/server/admin-customers';
import { reason } from '@/server/params';

const Body = z.object({ totalChances: z.number().int().min(0).max(1000).optional(), status: z.enum(['ELIGIBLE', 'BLOCKED']).optional(), expectedVersion: z.number().int().min(1), reason }).strict();
export const PATCH = handler(async (req, { params, requestId }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'eligibility.adjust');
  return adjustEligibility(ctx, uuidParam(params.customerId), await readJson(req, Body), requestId);
});
