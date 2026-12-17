import { handler, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { customerDetail } from '@/server/admin-customers';

export const GET = handler(async (_req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'customers.view');
  return customerDetail(ctx, uuidParam(params.customerId));
});
