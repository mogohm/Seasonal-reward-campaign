import { handler } from '@/server/http';
import { fail } from '@/server/errors';
import { pool } from '@/server/db/pool';
import { requirePublicCampaign } from '@/server/campaigns';
import { requireVerified } from '@/server/auth/customer-session';
import { acknowledgeResult } from '@/server/rewards/draw';

export const POST = handler(async (_req, { params }) => {
  const c = await requirePublicCampaign(pool(), params.slug ?? '');
  const s = await requireVerified(c.id);
  const ok = await acknowledgeResult(pool(), c.id, s.customerId, params.reference ?? '');
  if (!ok) throw fail(404, 'NOT_FOUND');
  if (ok === 'SEALED') throw fail(409, 'REVEAL_REQUIRED');
  return { acknowledged: true };
});
