import { handler } from '@/server/http';
import { fail } from '@/server/errors';
import { env } from '@/server/env';
import { pool } from '@/server/db/pool';
import { enforce } from '@/server/ratelimit';
import { requirePublicCampaign } from '@/server/campaigns';
import { requireVerified } from '@/server/auth/customer-session';
import { revealResult } from '@/server/rewards/draw';

/**
 * Mystery coupon tap. Owner-only and idempotent: it returns the reward that the draw transaction already
 * committed. It takes no body, so nothing from the client can influence the result, and it never touches
 * chances or stock. Wrong-owner and unknown references are indistinguishable.
 */
export const POST = handler(async (_req, { params }) => {
  const c = await requirePublicCampaign(pool(), params.slug ?? '');
  const s = await requireVerified(c.id);
  await enforce('reveal-session', s.id, env.drawRate.sessionMax, env.drawRate.windowSec);
  const reference = params.reference ?? '';
  const result = /^[A-Z0-9-]{8,40}$/.test(reference) ? await revealResult(pool(), c.id, s.customerId, reference) : null;
  if (!result) throw fail(404, 'NOT_FOUND');
  return { result };
});
