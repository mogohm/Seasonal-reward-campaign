import { z } from 'zod';
import { handler, uuidParam } from '@/server/http';
import { ApiError } from '@/server/errors';
import { env } from '@/server/env';
import { requirePermission } from '@/server/auth/admin';
import { previewImport, type Upload } from '@/server/imports/service';

const MappingSchema = z.object({ brandId: z.string().max(200).nullable().optional(), mobile: z.string().max(200).optional(), chances: z.string().max(200).nullable().optional(), nickname: z.string().max(200).nullable().optional() }).strict();

export const POST = handler(async (req, { params, requestId }) => {
  // Authorise BEFORE reading the body so unauthorised callers cannot make the server parse uploads.
  const ctx = await requirePermission(uuidParam(params.id), 'import.manage');
  const declared = Number(req.headers.get('content-length') ?? 0);
  const cap = env.importMaxFileBytes * env.importMaxFiles + 64 * 1024;
  if (declared > cap) throw new ApiError(413, 'FILE_TOO_LARGE', 'Upload is too large.');
  let form: FormData;
  try { form = await req.formData(); } catch { throw new ApiError(422, 'VALIDATION', 'Expected multipart form data.'); }
  const uploads: Upload[] = [];
  for (const v of form.getAll('files')) {
    if (typeof v === 'string') continue;
    if (v.size > env.importMaxFileBytes) throw new ApiError(413, 'FILE_TOO_LARGE', `File exceeds ${env.importMaxFileBytes} bytes.`);
    uploads.push({ filename: v.name, data: Buffer.from(await v.arrayBuffer()) });
  }
  let mapping = null;
  const raw = form.get('mapping');
  if (typeof raw === 'string' && raw) {
    let json: unknown;
    try { json = JSON.parse(raw); } catch { throw new ApiError(422, 'VALIDATION', 'Invalid mapping.'); }
    const p = MappingSchema.safeParse(json);
    if (!p.success) throw new ApiError(422, 'VALIDATION', 'Invalid mapping.');
    mapping = p.data;
  }
  return previewImport(ctx, uploads, mapping, requestId);
});
