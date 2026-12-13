import { createAccessControl } from 'better-auth/plugins/access';
import { adminAc, defaultStatements } from 'better-auth/plugins/admin/access';

/**
 * Who can do what:
 *  - admin:  everything, including managing users
 *  - dev:    view and edit sites
 *  - viewer: view only
 */
const statement = {
  ...defaultStatements,
  site: ['view', 'edit'],
} as const;

export const ac = createAccessControl(statement);

export const roles = {
  admin: ac.newRole({ ...adminAc.statements, site: ['view', 'edit'] }),
  dev: ac.newRole({ site: ['view', 'edit'] }),
  viewer: ac.newRole({ site: ['view'] }),
};

export type Role = keyof typeof roles;
export const ROLES: Role[] = ['admin', 'dev', 'viewer'];

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Admin',
  dev: 'Dev',
  viewer: 'Viewer',
};

export const ROLE_HINT: Record<Role, string> = {
  admin: 'Everything, including managing users',
  dev: 'View and edit sites',
  viewer: 'View only',
};

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && Object.hasOwn(roles, value);
}

export function canEditSites(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'dev';
}
