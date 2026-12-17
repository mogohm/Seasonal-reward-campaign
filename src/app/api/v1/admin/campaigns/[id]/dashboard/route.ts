import { handler, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { dashboard } from '@/server/dashboard';
import { dateParam } from '@/server/params';

export const GET = handler(async (req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'dashboard.view');
  const q = new URL(req.url).searchParams;
  return dashboard(ctx, { from: dateParam(q.get('from')), to: dateParam(q.get('to')) });
});
