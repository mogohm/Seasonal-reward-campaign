import { z } from 'zod';
import { handler, readJson } from '@/server/http';
import { verifyCustomer } from '@/server/eligibility/verify';
import { readSessionToken, setSessionCookie } from '@/server/auth/customer-session';

// Deliberately loose: malformed values must produce the same generic failure as a wrong pair.
const Body = z.object({ brandId: z.string().max(200), mobile: z.string().max(200) }).strict();

export const POST = handler(async (req, { params, ip }) => {
  const body = await readJson(req, Body);
  const out = await verifyCustomer(params.slug ?? '', await readSessionToken(), body.brandId, body.mobile, ip);
  await setSessionCookie(out.token);
  return { remaining: out.remaining, hasHistory: out.hasHistory };
});
