import { handler, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { listCustomers } from '@/server/admin-customers';
import { uuidOrNull } from '@/server/params';

export const GET = handler(async (req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'customers.view');
  const q = new URL(req.url).searchParams;
  return listCustomers(ctx, { q: q.get('q')?.slice(0, 80), cursor: uuidOrNull(q.get('cursor')), limit: Number(q.get('limit') ?? 50) || 50 });
});
