import 'server-only';
import { cookies } from 'next/headers';
import type { Db } from '../db/pool';
import { pool, withTx } from '../db/pool';
import { hashPassword, newId, newToken, sha256, verifyPassword } from '../crypto';
import { env } from '../env';
import { ApiError, fail } from '../errors';
import { hit } from '../ratelimit';
import { writeAudit } from '../audit/audit';
import { can, permissionsOf, ROLES, type Permission, type Role } from './permissions';

// Separate cookie from the customer session; SameSite=Strict. Deploy admin on its own host (see runbook).
export const ADMIN_COOKIE = 'src_admin';
export interface Admin { id: string; subject: string; displayName: string | null; platformAdmin: boolean }
export interface AdminCtx { admin: Admin; campaignId: string; roles: string[] }

// A fixed dummy hash keeps login timing uniform for unknown subjects.
let dummyHash: Promise<string> | undefined;
const dummy = () => (dummyHash ??= hashPassword('not-a-real-password'));

export async function login(subjectRaw: string, password: string, ip: string): Promise<{ token: string; admin: Admin }> {
  const subject = subjectRaw.trim().toLowerCase();
  const rl = env.loginRate;
  const checks = await Promise.all([hit('login-ip', ip, rl.ipMax, rl.windowSec), hit('login-subject', subject, rl.subjectMax, rl.windowSec)]);
  if (checks.some((c) => !c.allowed)) throw new ApiError(429, 'RATE_LIMITED', 'Too many attempts. Try again later.');
  const r = await pool().query<{ id: string; auth_subject: string; display_name: string | null; platform_admin: boolean; active: boolean; password_hash: string | null }>(
    `SELECT u.id, u.auth_subject, u.display_name, u.platform_admin, u.active, c.password_hash
     FROM admin_users u LEFT JOIN admin_credentials c ON c.admin_id = u.id WHERE u.auth_subject = $1`, [subject]);
  const u = r.rows[0];
  const ok = await verifyPassword(password, u?.password_hash ?? (await dummy()));
  if (!u || !u.active || !u.password_hash || !ok) throw new ApiError(401, 'INVALID_LOGIN', 'Invalid credentials.');
  const token = newToken();
  await withTx(async (tx) => {
    await tx.query(`INSERT INTO admin_sessions(id, token_hash, admin_id, expires_at) VALUES ($1,$2,$3, now() + make_interval(mins => $4))`,
      [newId(), sha256(token), u.id, env.adminSessionTtlMin]);
    await writeAudit(tx, { campaignId: null, adminId: u.id, action: 'ADMIN_LOGIN', entityType: 'admin_user', entityId: u.id });
  });
  return { token, admin: { id: u.id, subject: u.auth_subject, displayName: u.display_name, platformAdmin: u.platform_admin } };
}

export async function setAdminCookie(token: string): Promise<void> {
  (await cookies()).set(ADMIN_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: env.secureCookies, path: '/', maxAge: env.adminSessionTtlMin * 60 });
}
export async function logout(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value;
  if (token) await pool().query(`UPDATE admin_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`, [sha256(token)]);
  jar.set(ADMIN_COOKIE, '', { httpOnly: true, sameSite: 'strict', secure: env.secureCookies, path: '/', maxAge: 0 });
}

export async function currentAdmin(): Promise<Admin | null> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return null;
  const r = await pool().query<{ id: string; auth_subject: string; display_name: string | null; platform_admin: boolean }>(
    `SELECT u.id, u.auth_subject, u.display_name, u.platform_admin FROM admin_sessions s JOIN admin_users u ON u.id = s.admin_id
     WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.active`, [sha256(token)]);
  const u = r.rows[0];
  return u ? { id: u.id, subject: u.auth_subject, displayName: u.display_name, platformAdmin: u.platform_admin } : null;
}

export async function requireAdmin(): Promise<Admin> {
  const a = await currentAdmin();
  if (!a) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in required.');
  return a;
}

export async function rolesFor(db: Db, adminId: string, campaignId: string): Promise<string[]> {
  const r = await db.query<{ role: string }>(`SELECT role FROM admin_grants WHERE admin_id = $1 AND campaign_id = $2`, [adminId, campaignId]);
  return r.rows.map((x) => x.role);
}

/** Authorisation is evaluated on the server for every request from stored grants — never from UI state. */
export async function requirePermission(campaignId: string, permission: Permission): Promise<AdminCtx> {
  const admin = await requireAdmin();
  const roles = await rolesFor(pool(), admin.id, campaignId);
  if (!can(roles, permission)) {
    await writeAudit(pool(), { campaignId: roles.length ? campaignId : null, adminId: admin.id, roles, action: 'ACCESS_DENIED', entityType: 'permission', entityId: permission }).catch(() => {});
    throw new ApiError(403, 'FORBIDDEN', 'You do not have permission for this action.');
  }
  return { admin, campaignId, roles };
}

export const has = (ctx: AdminCtx, p: Permission): boolean => can(ctx.roles, p);

export async function campaignsFor(admin: Admin) {
  const r = await pool().query<{ id: string; slug: string; title: string; status: string; roles: string[] }>(
    `SELECT c.id, c.slug, c.title, c.status, COALESCE(array_agg(g.role) FILTER (WHERE g.role IS NOT NULL), '{}') AS roles
     FROM campaigns c LEFT JOIN admin_grants g ON g.campaign_id = c.id AND g.admin_id = $1
     GROUP BY c.id HAVING count(g.role) > 0 ORDER BY c.created_at DESC`, [admin.id]);
  return r.rows.map((c) => ({ ...c, permissions: permissionsOf(c.roles) }));
}

// ---- admin user + grant management (OWNER of the campaign) ----
export async function listAccess(campaignId: string) {
  const r = await pool().query(
    `SELECT u.id, u.auth_subject AS subject, u.display_name AS "displayName", u.active, array_agg(g.role ORDER BY g.role) AS roles
     FROM admin_grants g JOIN admin_users u ON u.id = g.admin_id WHERE g.campaign_id = $1 GROUP BY u.id ORDER BY u.auth_subject`, [campaignId]);
  return r.rows;
}

export async function upsertAdminWithGrants(ctx: AdminCtx, input: { subject: string; displayName?: string | null; password?: string | null; roles: Role[]; active?: boolean; reason: string }, requestId: string) {
  const subject = input.subject.trim().toLowerCase();
  for (const r of input.roles) if (!ROLES.includes(r)) throw fail(422, 'VALIDATION');
  return withTx(async (tx) => {
    let u = (await tx.query<{ id: string }>(`SELECT id FROM admin_users WHERE auth_subject = $1 FOR UPDATE`, [subject])).rows[0];
    let created = false;
    if (!u) {
      if (!input.password) throw new ApiError(422, 'VALIDATION', 'A password is required for a new admin.');
      u = { id: newId() };
      await tx.query(`INSERT INTO admin_users(id, auth_subject, display_name) VALUES ($1,$2,$3)`, [u.id, subject, input.displayName ?? null]);
      created = true;
    }
    if (u.id === ctx.admin.id && !input.roles.includes('OWNER')) throw new ApiError(409, 'CONFLICT', 'You cannot remove your own OWNER grant.');
    if (input.password) {
      await tx.query(`INSERT INTO admin_credentials(admin_id, password_hash) VALUES ($1,$2) ON CONFLICT (admin_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = now()`,
        [u.id, await hashPassword(input.password)]);
      if (!created) await tx.query(`UPDATE admin_sessions SET revoked_at = now() WHERE admin_id = $1 AND revoked_at IS NULL`, [u.id]);
    }
    if (input.active !== undefined && u.id !== ctx.admin.id) await tx.query(`UPDATE admin_users SET active = $2 WHERE id = $1`, [u.id, input.active]);
    const before = await rolesFor(tx, u.id, ctx.campaignId);
    await tx.query(`DELETE FROM admin_grants WHERE admin_id = $1 AND campaign_id = $2`, [u.id, ctx.campaignId]);
    for (const role of new Set(input.roles)) await tx.query(`INSERT INTO admin_grants(admin_id, campaign_id, role) VALUES ($1,$2,$3)`, [u.id, ctx.campaignId, role]);
    await writeAudit(tx, { campaignId: ctx.campaignId, adminId: ctx.admin.id, roles: ctx.roles, requestId, action: created ? 'ADMIN_CREATED' : 'ADMIN_GRANTS_UPDATED',
      entityType: 'admin_user', entityId: u.id, changes: { before, after: [...new Set(input.roles)], passwordChanged: Boolean(input.password), active: input.active }, reason: input.reason });
    return { id: u.id, created };
  });
}
