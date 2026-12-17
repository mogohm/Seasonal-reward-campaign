import { endDemoSession, sameOrigin } from '@/demo/auth';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'FORBIDDEN' }, { status: 403 });
  await endDemoSession();
  return Response.json({ ok: true }, { headers: { 'cache-control': 'no-store' } });
}
