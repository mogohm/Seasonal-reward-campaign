import { z } from 'zod';
import { handler, readJson, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { updateReward } from '@/server/rewards/admin';
import { reason } from '@/server/params';

const Body = z.object({
  expectedVersion: z.number().int().min(1), reason,
  changes: z.object({
    name: z.string().trim().min(1).max(120), displayValue: z.string().trim().min(1).max(60), conditions: z.string().trim().min(1).max(500),
    imagePath: z.string().max(200).nullable(), tier: z.string().trim().max(40).nullable(),
    weight: z.number().int().min(0).max(1_000_000), stockTotal: z.number().int().min(0).max(10_000_000),
    locked: z.boolean(), active: z.boolean(), visible: z.boolean(),
    availableFrom: z.iso.datetime({ offset: true }).nullable(), availableUntil: z.iso.datetime({ offset: true }).nullable(), dailyCap: z.number().int().min(1).max(10_000_000).nullable(),
  }).partial().strict(),
}).strict();
export const PATCH = handler(async (req, { params, requestId }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'rewards.edit');
  const b = await readJson(req, Body);
  return updateReward(ctx, uuidParam(params.rewardId), b.expectedVersion, b.changes, b.reason, requestId);
});
