export function GET() {
  return Response.json({ ok: true, target: 'demo' }, { headers: { 'cache-control': 'no-store' } });
}
