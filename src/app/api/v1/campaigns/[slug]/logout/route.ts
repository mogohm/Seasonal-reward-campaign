import { handler } from '@/server/http';
import { pool } from '@/server/db/pool';
import { campaignBySlug } from '@/server/campaigns';
import { clearSessionCookie, findSession, readSessionToken, revokeSession } from '@/server/auth/customer-session';

export const POST = handler(async (_req, { params }) => {
  const c = await campaignBySlug(pool(), params.slug ?? '');
  if (c) {
    const s = await findSession(pool(), await readSessionToken(), c.id);
    if (s) await revokeSession(pool(), s.id);
  }
  await clearSessionCookie();
  return { ok: true };
});
