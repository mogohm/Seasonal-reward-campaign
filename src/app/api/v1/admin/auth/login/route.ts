import { z } from 'zod';
import { handler, readJson } from '@/server/http';
import { login, setAdminCookie } from '@/server/auth/admin';

const Body = z.object({ subject: z.string().min(1).max(200), password: z.string().min(1).max(200) }).strict();
export const POST = handler(async (req, { ip }) => {
  const b = await readJson(req, Body);
  const out = await login(b.subject, b.password, ip);
  await setAdminCookie(out.token);
  return { subject: out.admin.subject, displayName: out.admin.displayName };
});
