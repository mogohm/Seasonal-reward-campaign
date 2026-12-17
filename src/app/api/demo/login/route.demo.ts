import { allowAttempt, checkAccessCode, sameOrigin, startDemoSession } from '@/demo/auth';

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json(403, { error: 'FORBIDDEN' });
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]?.trim() || 'local';
  if (!allowAttempt(ip)) return json(429, { error: 'RATE_LIMITED' });
  let code = '';
  try { const b = (await req.json()) as { code?: unknown }; if (typeof b.code === 'string') code = b.code.slice(0, 200); } catch { /* treated as a wrong code */ }
  if (!checkAccessCode(code)) return json(401, { error: 'ACCESS_DENIED' });
  await startDemoSession();
  return json(200, { ok: true });
}
