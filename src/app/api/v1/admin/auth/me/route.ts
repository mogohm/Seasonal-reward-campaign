import { handler } from '@/server/http';
import { campaignsFor, requireAdmin } from '@/server/auth/admin';
import { env } from '@/server/env';

export const GET = handler(async () => {
  const admin = await requireAdmin();
  return { subject: admin.subject, displayName: admin.displayName, platformAdmin: admin.platformAdmin, environment: env.appEnv, campaigns: await campaignsFor(admin) };
});
