import { handler, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { auditLog } from '@/server/dashboard';
import { dateParam } from '@/server/params';

export const GET = handler(async (req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'audit.viewOwn');
  const q = new URL(req.url).searchParams;
  return auditLog(ctx, { action: q.get('action')?.slice(0, 60), actor: q.get('actor')?.slice(0, 200), from: dateParam(q.get('from')), to: dateParam(q.get('to')), cursor: q.get('cursor'), limit: Number(q.get('limit') ?? 50) || 50 });
});
