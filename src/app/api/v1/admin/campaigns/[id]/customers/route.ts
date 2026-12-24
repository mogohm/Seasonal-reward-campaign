import { z } from 'zod';
import { handler, readJson, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { addMember, listCustomers } from '@/server/admin-customers';
import { reason, uuidOrNull } from '@/server/params';

export const GET = handler(async (req, { params }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'customers.view');
  const q = new URL(req.url).searchParams;
  return listCustomers(ctx, { q: q.get('q')?.slice(0, 80), cursor: uuidOrNull(q.get('cursor')), limit: Number(q.get('limit') ?? 50) || 50 });
});

// One member typed in by hand. Same permission as a file import; the body never goes into a URL or a log.
const Body = z.object({ mobile: z.string().trim().min(1).max(40), brandId: z.string().max(80).nullable().optional(), totalChances: z.number().int().min(0).max(1000).optional(), reason }).strict();
export const POST = handler(async (req, { params, requestId }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'import.manage');
  return addMember(ctx, await readJson(req, Body), requestId);
});
