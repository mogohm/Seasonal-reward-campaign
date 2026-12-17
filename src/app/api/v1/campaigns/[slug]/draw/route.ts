import { z } from 'zod';
import { handler, readJson } from '@/server/http';
import { fail } from '@/server/errors';
import { env } from '@/server/env';
import { pool } from '@/server/db/pool';
import { enforce } from '@/server/ratelimit';
import { requirePublicCampaign } from '@/server/campaigns';
import { requireVerified } from '@/server/auth/customer-session';
import { performDraw } from '@/server/rewards/draw';

// giftId is presentation only (which box was tapped). .strict() rejects any attempt to send a reward/outcome.
const Body = z.object({ intentId: z.string().uuid(), giftId: z.number().int().min(1).max(7) }).strict();

export const POST = handler(async (req, { params }) => {
  const key = req.headers.get('idempotency-key') ?? '';
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(key)) throw fail(422, 'VALIDATION');
  const body = await readJson(req, Body);
  const c = await requirePublicCampaign(pool(), params.slug ?? '');
  const s = await requireVerified(c.id);
  await enforce('draw-session', s.id, env.drawRate.sessionMax, env.drawRate.windowSec);
  return performDraw({ campaignId: c.id, customerId: s.customerId, intentId: body.intentId, idempotencyKey: key, giftNo: body.giftId });
});
