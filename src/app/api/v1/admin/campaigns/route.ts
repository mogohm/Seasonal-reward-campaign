import { z } from 'zod';
import { handler, readJson } from '@/server/http';
import { campaignsFor, requireAdmin } from '@/server/auth/admin';
import { createCampaign } from '@/server/settings/service';

export const GET = handler(async () => ({ campaigns: await campaignsFor(await requireAdmin()) }));

const Body = z.object({ slug: z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/), title: z.string().trim().min(1).max(120), themeKey: z.string().min(1).max(64) }).strict();
export const POST = handler(async (req, { requestId }) => createCampaign(await requireAdmin(), await readJson(req, Body), requestId));
