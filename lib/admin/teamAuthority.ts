import type { AdminPermission, AdminRole } from '@/lib/constants/adminPermissions';
import { getDefaultPermissions } from '@/lib/constants/adminPermissions';

/**
 * "Manage users" lets someone run the team. It must never let them become, or
 * act on, someone above themselves. Every address that changes an account asks
 * here, so the rule cannot differ between them.
 *
 * A person may only touch an account, or hand out access, that is within what
 * they hold: no higher role, and no permission they do not have.
 */
const ROLE_RANK: Record<string, number> = {
  customer: 0,
  operations: 1,
  content: 1,
  support: 1,
  admin: 2,
  super_admin: 3,
};

export interface AccessHolder {
  role?: string | null;
  permissions?: readonly string[] | null;
}

/** An unknown role (written by another portal) ranks as an administrator's, so it is protected, not open. */
const rankOf = (role: string | null | undefined) => (role ? ROLE_RANK[role] ?? 2 : 0);

function permissionsOf(holder: AccessHolder): readonly string[] {
  if (!holder.role || holder.role === 'customer') return [];
  // Administrators always hold everything, whatever list is stored on them.
  if (rankOf(holder.role) >= 2) return getDefaultPermissions(holder.role as AdminRole);
  return holder.permissions?.length
    ? holder.permissions
    : getDefaultPermissions(holder.role as AdminRole);
}

export function isWithinAuthority(actor: AccessHolder, target: AccessHolder): boolean {
  if (actor.role === 'super_admin') return true;
  if (rankOf(target.role) > rankOf(actor.role)) return false;
  const held = new Set(permissionsOf(actor));
  return permissionsOf(target).every((permission) => held.has(permission as AdminPermission));
}

export const ABOVE_AUTHORITY_MESSAGE =
  'This account has more access than yours. Ask a super administrator to change it.';
export const GRANT_ABOVE_AUTHORITY_MESSAGE =
  'You can only give access that you have yourself. Ask a super administrator for more.';
