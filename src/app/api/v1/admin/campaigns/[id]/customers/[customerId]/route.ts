import { z } from 'zod';
import { handler, readJson, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { changeMemberId, customerDetail } from '@/server/admin-customers';
import { reason } from '@/server/params';

export const GET = handler(async (_req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'customers.view');
  return customerDetail(ctx, uuidParam(params.customerId));
});

// Change the account ID of one member. Same permission as adjusting chances.
const Body = z.object({ brandId: z.string().trim().min(1).max(80), reason }).strict();
export const PATCH = handler(async (req, { params, requestId }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'eligibility.adjust');
  return changeMemberId(ctx, uuidParam(params.customerId), await readJson(req, Body), requestId);
});
