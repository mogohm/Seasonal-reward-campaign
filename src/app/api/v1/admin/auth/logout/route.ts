import { handler } from '@/server/http';
import { logout } from '@/server/auth/admin';

export const POST = handler(async () => { await logout(); return { ok: true }; });
