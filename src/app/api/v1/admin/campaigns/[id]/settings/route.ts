import { z } from 'zod';
import { handler, readJson, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { getSettings, updateSettings } from '@/server/settings/service';
import { reason } from '@/server/params';

export const GET = handler(async (_req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'settings.view');
  return getSettings(ctx.campaignId);
});

const iso = z.string().datetime({ offset: true }).nullable();
const Body = z.object({
  expectedVersion: z.number().int().min(1), reason,
  changes: z.object({
    title: z.string().trim().min(1).max(120), themeKey: z.string().min(1).max(64), startAt: iso, endAtExclusive: iso,
    rewardMode: z.enum(['GUARANTEED', 'ALLOW_NO_REWARD']).nullable(), redistribution: z.enum(['RENORMALIZE', 'TO_NO_REWARD']).nullable(),
    noRewardWeight: z.number().int().min(1).max(1_000_000).nullable(), currentTermsVersion: z.string().min(1).max(64).nullable(),
    status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED', 'ENDED', 'MAINTENANCE']), config: z.record(z.string(), z.unknown()),
  }).partial().strict(),
}).strict();
export const PATCH = handler(async (req, { params, requestId }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'settings.editDraft');
  const b = await readJson(req, Body);
  return updateSettings(ctx, b.expectedVersion, b.changes, b.reason, requestId);
});
