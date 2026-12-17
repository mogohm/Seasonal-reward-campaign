import { handler, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { listWinners } from '@/server/claims/service';
import { winnerFilters } from '@/server/claims/filters';

export const GET = handler(async (req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'winners.view');
  return listWinners(ctx, winnerFilters(new URL(req.url).searchParams));
});
