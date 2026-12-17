// Least-privilege matrix from docs/06-permissions.md (proposed; confirm with owner). Deny by default.
// Grants are campaign-scoped. EXPORTER is additive only: it never grants read access by itself,
// and no other role (including OWNER) may export PII without it.
export const ROLES = ['OWNER', 'OPERATION', 'CS', 'AUDITOR', 'EXPORTER'] as const;
export type Role = (typeof ROLES)[number];

export type Permission =
  | 'dashboard.view' | 'dashboard.full'
  | 'customers.view' | 'customers.pii' | 'import.manage' | 'eligibility.adjust'
  | 'rewards.view' | 'rewards.edit'
  | 'winners.view' | 'winners.pii' | 'claims.update' | 'claims.cancel'
  | 'settings.view' | 'settings.editDraft' | 'settings.publish'
  | 'grants.manage' | 'audit.viewAll' | 'audit.viewOwn' | 'export.pii';

const MATRIX: Record<Role, readonly Permission[]> = {
  OWNER: ['dashboard.view', 'dashboard.full', 'customers.view', 'customers.pii', 'import.manage', 'eligibility.adjust', 'rewards.view', 'rewards.edit',
    'winners.view', 'winners.pii', 'claims.update', 'claims.cancel', 'settings.view', 'settings.editDraft', 'settings.publish', 'grants.manage', 'audit.viewAll', 'audit.viewOwn'],
  OPERATION: ['dashboard.view', 'dashboard.full', 'customers.view', 'import.manage', 'eligibility.adjust', 'rewards.view', 'rewards.edit', 'winners.view', 'settings.view', 'settings.editDraft', 'audit.viewOwn'],
  CS: ['dashboard.view', 'winners.view', 'winners.pii', 'claims.update', 'audit.viewOwn'],
  AUDITOR: ['dashboard.view', 'dashboard.full', 'customers.view', 'rewards.view', 'winners.view', 'settings.view', 'audit.viewAll', 'audit.viewOwn'],
  EXPORTER: [],
};

export function can(roles: readonly string[], permission: Permission): boolean {
  if (permission === 'export.pii') {
    // EXPORTER plus a base role that can read winners.
    return roles.includes('EXPORTER') && roles.some((r) => r !== 'EXPORTER' && MATRIX[r as Role]?.includes('winners.view'));
  }
  return roles.some((r) => MATRIX[r as Role]?.includes(permission) ?? false);
}

export function permissionsOf(roles: readonly string[]): Permission[] {
  const all = new Set<Permission>();
  for (const r of roles) for (const p of MATRIX[r as Role] ?? []) all.add(p);
  if (can(roles, 'export.pii')) all.add('export.pii');
  return [...all];
}
