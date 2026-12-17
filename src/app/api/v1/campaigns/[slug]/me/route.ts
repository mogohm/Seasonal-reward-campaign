import { handler } from '@/server/http';
import { pool } from '@/server/db/pool';
import { requirePublicCampaign } from '@/server/campaigns';
import { requireVerified } from '@/server/auth/customer-session';
import { meState } from '@/server/rewards/draw';

export const GET = handler(async (_req, { params }) => {
  const c = await requirePublicCampaign(pool(), params.slug ?? '');
  const s = await requireVerified(c.id);
  return meState(c.id, s.customerId);
});
