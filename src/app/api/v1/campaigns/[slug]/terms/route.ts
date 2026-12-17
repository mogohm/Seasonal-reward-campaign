import { z } from 'zod';
import { handler, readJson } from '@/server/http';
import { fail } from '@/server/errors';
import { pool } from '@/server/db/pool';
import { requirePublicCampaign } from '@/server/campaigns';
import { acceptTerms, currentTerms } from '@/server/eligibility/terms';
import { readSessionToken, setSessionCookie } from '@/server/auth/customer-session';

export const GET = handler(async (_req, { params }) => {
  const c = await requirePublicCampaign(pool(), params.slug ?? '');
  const doc = await currentTerms(pool(), c.id, c.current_terms_version);
  if (!doc) throw fail(404, 'NOT_FOUND');
  return doc;
});

// accepted must be the literal true: there is no implicit or pre-checked acceptance. No client timestamp is accepted.
const Body = z.object({ version: z.string().min(1).max(64), accepted: z.literal(true) }).strict();

export const POST = handler(async (req, { params }) => {
  const body = await readJson(req, Body);
  const out = await acceptTerms(params.slug ?? '', await readSessionToken(), body.version);
  if (out.newToken) await setSessionCookie(out.newToken);
  return { acceptedVersion: out.acceptedVersion };
});
