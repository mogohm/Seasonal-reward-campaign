import 'server-only';
import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { ApiError, fail, PUBLIC_MESSAGES } from './errors';
import { env } from './env';
import { log } from './log';

export interface Ctx { params: Record<string, string>; requestId: string; ip: string }
type RouteCtx = { params: Promise<Record<string, string | string[] | undefined>> };
type Fn = (req: NextRequest, ctx: Ctx) => Promise<Response | object | null>;

const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' };
const MAX_JSON_BYTES = 64 * 1024;

export function clientIp(req: NextRequest): string {
  // Next's server populates x-forwarded-for from the socket; behind a proxy the proxy must overwrite it.
  const xff = req.headers.get('x-forwarded-for');
  return (xff?.split(',')[0] ?? '').trim() || 'unknown';
}

/** CSRF: mutations must carry our custom header (not settable cross-site without CORS) and a same-origin Origin if present. */
function assertSameOrigin(req: NextRequest): void {
  if (req.headers.get('x-requested-with') !== 'fetch') throw fail(403, 'FORBIDDEN');
  const origin = req.headers.get('origin');
  if (!origin) {
    const site = req.headers.get('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') throw fail(403, 'FORBIDDEN');
    return;
  }
  let host: string;
  try { host = new URL(origin).host; } catch { throw fail(403, 'FORBIDDEN'); }
  const allowed = new Set<string>([req.headers.get('host') ?? '', new URL(env.baseUrl).host]);
  if (!allowed.has(host)) throw fail(403, 'FORBIDDEN');
}

export function handler(fn: Fn) {
  return async (req: NextRequest, rc: RouteCtx): Promise<Response> => {
    const requestId = crypto.randomBytes(8).toString('hex');
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') assertSameOrigin(req);
      const raw = await rc.params;
      const params: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw ?? {})) if (typeof v === 'string') params[k] = v;
      const out = await fn(req, { params, requestId, ip: clientIp(req) });
      if (out instanceof Response) {
        for (const [k, v] of Object.entries(NO_STORE)) if (!out.headers.has(k)) out.headers.set(k, v);
        out.headers.set('x-request-id', requestId);
        return out;
      }
      return NextResponse.json({ data: out }, { headers: { ...NO_STORE, 'x-request-id': requestId } });
    } catch (e) {
      if (e instanceof ApiError) {
        return NextResponse.json({ error: { code: e.code, message: e.message, requestId, ...(e.details !== undefined ? { details: e.details } : {}) } },
          { status: e.status, headers: { ...NO_STORE, 'x-request-id': requestId } });
      }
      // Never leak SQL or stack details to the client; log only the error class and message.
      const err = e as Error;
      log('error', 'unhandled', { requestId, path: new URL(req.url).pathname.replace(/[A-Z]{2}-[0-9A-Z-]{14}/g, ':ref'), name: err?.name, message: err?.message?.slice(0, 300) });
      return NextResponse.json({ error: { code: 'INTERNAL', message: PUBLIC_MESSAGES.INTERNAL, requestId } },
        { status: 500, headers: { ...NO_STORE, 'x-request-id': requestId } });
    }
  };
}

export async function readJson<T extends z.ZodType>(req: NextRequest, schema: T): Promise<z.infer<T>> {
  const ct = req.headers.get('content-type') ?? '';
  if (!ct.toLowerCase().startsWith('application/json')) throw fail(422, 'VALIDATION');
  const text = await req.text();
  if (Buffer.byteLength(text) > MAX_JSON_BYTES) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Payload too large');
  let body: unknown;
  try { body = JSON.parse(text); } catch { throw fail(422, 'VALIDATION'); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(422, 'VALIDATION', PUBLIC_MESSAGES.VALIDATION, parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  return parsed.data;
}

export const uuidParam = (v: string | undefined): string => {
  if (!v || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) throw fail(404, 'NOT_FOUND');
  return v.toLowerCase();
};
