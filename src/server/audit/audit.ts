import 'server-only';
import type { Db } from '../db/pool';
import { newId } from '../crypto';
import { maskBrandId, maskMobile } from '@/lib/phone';

export interface AuditInput {
  campaignId: string | null; adminId: string | null; roles?: string[]; requestId?: string;
  action: string; entityType: string; entityId?: string | null; changes?: Record<string, unknown>; reason?: string | null;
}

/** Audit payloads never hold full PII: known identifier keys are masked before storage. */
export function redactChanges(v: unknown, depth = 0): unknown {
  if (depth > 5 || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => redactChanges(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (/mobile|phone/i.test(k) && typeof val === 'string') out[k] = maskMobile(val);
    else if (/brand_?id/i.test(k) && typeof val === 'string') out[k] = maskBrandId(val);
    else if (/password|token|secret/i.test(k)) out[k] = '[redacted]';
    else out[k] = redactChanges(val, depth + 1);
  }
  return out;
}

export async function writeAudit(db: Db, a: AuditInput): Promise<void> {
  await db.query(
    `INSERT INTO audit_events(id, campaign_id, admin_id, action, entity_type, entity_id, redacted_changes, reason, actor_roles, request_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [newId(), a.campaignId, a.adminId, a.action, a.entityType, a.entityId ?? null, JSON.stringify(redactChanges(a.changes ?? {})),
      a.reason ?? null, a.roles?.join(',') ?? null, a.requestId ?? null]);
}
