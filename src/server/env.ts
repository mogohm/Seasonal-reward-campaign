import 'server-only';

export type AppEnv = 'local' | 'test' | 'staging' | 'production';

function int(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer`);
  return n;
}

/** All values are read lazily so `next build` never needs runtime secrets. */
export const env = {
  get appEnv(): AppEnv {
    const v = process.env.APP_ENV ?? 'local';
    if (v !== 'local' && v !== 'test' && v !== 'staging' && v !== 'production') throw new Error('APP_ENV invalid');
    return v;
  },
  get isProduction(): boolean { return this.appEnv === 'production'; },
  get databaseUrl(): string {
    const v = process.env.DATABASE_URL;
    if (!v) throw new Error('DATABASE_URL is not configured');
    return v;
  },
  get authSecret(): string {
    const v = process.env.AUTH_SECRET;
    if (!v || v.length < 32) throw new Error('AUTH_SECRET must be set to at least 32 characters');
    return v;
  },
  get baseUrl(): string { return process.env.APP_BASE_URL ?? 'http://localhost:3000'; },
  get secureCookies(): boolean { return this.baseUrl.startsWith('https://'); },
  // --- D09 (pending): TTLs and rate limits. Values below are DEVELOPMENT DEFAULTS, not approved policy. ---
  get customerSessionTtlMin(): number { return int('CUSTOMER_SESSION_TTL_MIN', 30); },
  get adminSessionTtlMin(): number { return int('ADMIN_SESSION_TTL_MIN', 60); },
  get verifyRate() {
    return {
      windowSec: int('VERIFY_RATE_WINDOW_SEC', 600),
      ipMax: int('VERIFY_RATE_IP_MAX', 30),
      sessionMax: int('VERIFY_RATE_SESSION_MAX', 10),
      identifierMax: int('VERIFY_RATE_IDENTIFIER_MAX', 8),
    };
  },
  get loginRate() { return { windowSec: int('LOGIN_RATE_WINDOW_SEC', 600), ipMax: int('LOGIN_RATE_IP_MAX', 30), subjectMax: int('LOGIN_RATE_SUBJECT_MAX', 8) }; },
  get drawRate() { return { windowSec: 60, sessionMax: int('DRAW_RATE_SESSION_MAX', 30) }; },
  // --- D05 (pending): import limits. Development defaults. ---
  get importMaxFileBytes(): number { return int('IMPORT_MAX_FILE_BYTES', 5 * 1024 * 1024); },
  get importMaxFiles(): number { return int('IMPORT_MAX_FILES', 10); },
  get importMaxRows(): number { return int('IMPORT_MAX_ROWS', 20000); },
  get importPreviewTtlMin(): number { return int('IMPORT_PREVIEW_TTL_MIN', 60); },
  /**
   * Marketing collection sheet (optional). Null = nothing is ever sent. The address must be a Google Apps Script
   * web app over https, so a typo can never post member data to some other host.
   */
  get sheetWebhook(): { url: string; secret: string } | null {
    const url = process.env.SHEET_WEBHOOK_URL ?? '';
    const secret = process.env.SHEET_WEBHOOK_SECRET ?? '';
    if (!url && !secret) return null;
    let host = '';
    try { const u = new URL(url); host = u.protocol === 'https:' ? u.hostname : ''; } catch { /* invalid */ }
    if (host !== 'script.google.com') throw new Error('SHEET_WEBHOOK_URL must be an https://script.google.com/... web app address');
    if (secret.length < 24) throw new Error('SHEET_WEBHOOK_SECRET must be set to at least 24 characters');
    return { url, secret };
  },
  get dbPoolMax(): number { return int('DB_POOL_MAX', 10); },
};
