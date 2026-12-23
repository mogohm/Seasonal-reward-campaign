import { z } from 'zod';
import { handler, readJson, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { createReward, listRewards } from '@/server/rewards/admin';
import { reason } from '@/server/params';

export const GET = handler(async (_req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'rewards.view');
  return listRewards(ctx.campaignId);
});

const Body = z.object({
  name: z.string().trim().min(1).max(120), displayValue: z.string().trim().min(1).max(60), conditions: z.string().trim().min(1).max(500),
  imagePath: z.string().max(200).nullable().optional(), tier: z.string().trim().max(40).nullable().optional(),
  weight: z.number().int().min(0).max(1_000_000), stockTotal: z.number().int().min(0).max(10_000_000),
  locked: z.boolean().optional(), active: z.boolean().optional(), visible: z.boolean().optional(), reason,
  availableFrom: z.iso.datetime({ offset: true }).nullable().optional(), availableUntil: z.iso.datetime({ offset: true }).nullable().optional(), dailyCap: z.number().int().min(1).max(10_000_000).nullable().optional(),
}).strict();
export const POST = handler(async (req, { params, requestId }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'rewards.edit');
  const { reason: why, ...input } = await readJson(req, Body);
  return createReward(ctx, input, why, requestId);
});
