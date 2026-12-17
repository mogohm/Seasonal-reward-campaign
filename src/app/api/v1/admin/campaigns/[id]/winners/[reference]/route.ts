import { handler, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { winnerDetail } from '@/server/claims/service';

export const GET = handler(async (_req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'winners.view');
  return winnerDetail(ctx, (params.reference ?? '').slice(0, 40));
});
