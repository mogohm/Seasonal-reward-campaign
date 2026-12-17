import { GatewayError, type CampaignGateway, type DrawResponse, type MeState, type ResultsBundle, type ResultView, type TermsDoc } from './types';
import { msg } from './messages';

const TIMEOUT_MS = 15_000;

/** Same-origin JSON client. Network failures and timeouts surface as code NETWORK so screens can run result recovery. */
export async function api<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string>; form?: FormData } = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: ctrl.signal,
      headers: { 'X-Requested-With': 'fetch', ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
    });
  } catch {
    throw new GatewayError('NETWORK', msg('NETWORK'));
  } finally {
    clearTimeout(timer);
  }
  let json: { data?: T; error?: { code: string; message: string; details?: unknown } } | null = null;
  try { json = await res.json(); } catch { /* non-JSON error body */ }
  if (!res.ok || !json || json.error) {
    const code = json?.error?.code ?? (res.status >= 500 ? 'NETWORK' : 'INTERNAL');
    const e = new GatewayError(code, json?.error?.message ?? msg(code), res.status);
    (e as GatewayError & { details?: unknown }).details = json?.error?.details;
    throw e;
  }
  return json.data as T;
}

export function httpGateway(slug: string): CampaignGateway {
  const base = `/api/v1/campaigns/${encodeURIComponent(slug)}`;
  return {
    terms: () => api<TermsDoc>(`${base}/terms`),
    acceptTerms: async (version) => { await api(`${base}/terms`, { method: 'POST', body: { version, accepted: true } }); },
    verify: (brandId, mobile) => api(`${base}/verify`, { method: 'POST', body: { brandId, mobile } }),
    me: () => api<MeState>(`${base}/me`),
    draw: (intentId, giftNo, idempotencyKey) => api<DrawResponse>(`${base}/draw`, { method: 'POST', body: { intentId, giftId: giftNo }, headers: { 'Idempotency-Key': idempotencyKey } }),
    results: () => api<ResultsBundle>(`${base}/results`),
    reveal: async (reference) => (await api<{ result: ResultView }>(`${base}/results/${encodeURIComponent(reference)}/reveal`, { method: 'POST' })).result,
    acknowledge: async (reference) => { await api(`${base}/results/${encodeURIComponent(reference)}/acknowledge`, { method: 'POST' }); },
    logout: async () => { await api(`${base}/logout`, { method: 'POST' }); },
  };
}
