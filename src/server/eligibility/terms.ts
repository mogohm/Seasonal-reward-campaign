import 'server-only';
import type { Db } from '../db/pool';
import { withTx } from '../db/pool';
import { newId } from '../crypto';
import { fail } from '../errors';
import { requirePublicCampaign } from '../campaigns';
import { createSession, findSession } from '../auth/customer-session';
import type { TermsDoc } from '@/lib/types';

export async function currentTerms(db: Db, campaignId: string, version: string | null): Promise<TermsDoc | null> {
  if (!version) return null;
  const r = await db.query<{ version: string; terms_text: string; privacy_text: string }>(
    `SELECT version, terms_text, privacy_text FROM terms_versions WHERE campaign_id = $1 AND version = $2`, [campaignId, version]);
  const t = r.rows[0];
  return t ? { version: t.version, termsText: t.terms_text, privacyText: t.privacy_text } : null;
}

export async function sessionAcceptedVersion(db: Db, sessionId: string, version: string): Promise<boolean> {
  const r = await db.query(`SELECT 1 FROM terms_acceptances WHERE session_id = $1 AND terms_version = $2 LIMIT 1`, [sessionId, version]);
  return (r.rowCount ?? 0) > 0;
}
export async function customerAcceptedVersion(db: Db, campaignId: string, customerId: string, version: string): Promise<boolean> {
  const r = await db.query(
    `SELECT 1 FROM terms_acceptances WHERE campaign_id = $1 AND customer_id = $2 AND terms_version = $3 LIMIT 1`, [campaignId, customerId, version]);
  return (r.rowCount ?? 0) > 0;
}

/**
 * Records explicit acceptance of the CURRENT terms version. accepted_at is the database clock.
 * Returns a new session token when a pre-verification session had to be created.
 */
export async function acceptTerms(slug: string, token: string | null, version: string): Promise<{ newToken: string | null; acceptedVersion: string }> {
  return withTx(async (tx) => {
    const c = await requirePublicCampaign(tx, slug);
    if (c.status === 'MAINTENANCE' || c.status === 'PAUSED') throw fail(503, 'MAINTENANCE');
    if (!c.current_terms_version) throw fail(503, 'MAINTENANCE');
    if (version !== c.current_terms_version) throw fail(409, 'TERMS_VERSION_MISMATCH', { currentVersion: c.current_terms_version });
    const existing = await findSession(tx, token, c.id);
    let sessionId = existing?.id ?? null;
    let newToken: string | null = null;
    if (!sessionId) {
      const s = await createSession(tx, c.id, null);
      sessionId = s.id; newToken = s.token;
    }
    if (!(await sessionAcceptedVersion(tx, sessionId, version))) {
      await tx.query(
        `INSERT INTO terms_acceptances(id, campaign_id, session_id, customer_id, terms_version) VALUES ($1, $2, $3, $4, $5)`,
        [newId(), c.id, sessionId, existing?.customerId ?? null, version]);
    }
    return { newToken, acceptedVersion: version };
  });
}
