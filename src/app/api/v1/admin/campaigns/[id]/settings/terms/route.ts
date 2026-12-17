import { z } from 'zod';
import { handler, readJson, uuidParam } from '@/server/http';
import { requirePermission } from '@/server/auth/admin';
import { publishTerms } from '@/server/settings/service';
import { reason } from '@/server/params';

// Plain text only: terms are rendered as text nodes, never as HTML.
const Body = z.object({ version: z.string().regex(/^[A-Za-z0-9._-]{1,40}$/), termsText: z.string().trim().min(1).max(50_000), privacyText: z.string().trim().min(1).max(50_000), reason }).strict();
export const POST = handler(async (req, { params, requestId }) => {
  const ctx = await requirePermission(uuidParam(params.id), 'settings.editDraft');
  return publishTerms(ctx, await readJson(req, Body), requestId);
});
