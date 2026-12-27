import { PERMISSIONS } from "../common/constants/permissions.js"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { isGeoInScope, resolveTenantScope } from "../common/utils/tenant-scope.util.js"

export type UserAccessTarget = {
  tenantRoles: Array<{
    isActive: boolean
    stateId: string | null
    districtId: string | null
    ulbId: string | null
    wardId: string | null
    role?: { name: string } | null
  }>
}

/**
 * True for signups waiting on approval: no active roles, or only PENDING_APPROVAL.
 * A global ADMIN also has no geo on its role, so the role name decides — not missing geo.
 */
function isUnaffiliatedOrPending(target: UserAccessTarget): boolean {
  return target.tenantRoles.filter(role => role.isActive).every(role => role.role?.name === "PENDING_APPROVAL")
}

export function canViewUser(actor: AuthenticatedUser, target: UserAccessTarget): boolean {
  const scope = resolveTenantScope(actor.tenantRoles)
  if (scope.isGlobal) return true
  if (actor.permissions.includes(PERMISSIONS.ROLE_ASSIGN) && isUnaffiliatedOrPending(target)) return true
  return target.tenantRoles.some(role => role.isActive && isGeoInScope(scope, role))
}

/**
 * Mutations (update / assign / deactivate / delete / import) need more than visibility: a scoped manager
 * may only act on users whose every active role sits inside the manager's scope. Otherwise a ULB manager
 * could disable a district or global ADMIN who merely also holds one ward role in that ULB.
 */
export function canManageUser(actor: AuthenticatedUser, target: UserAccessTarget): boolean {
  const scope = resolveTenantScope(actor.tenantRoles)
  if (scope.isGlobal) return true
  if (actor.permissions.includes(PERMISSIONS.ROLE_ASSIGN) && isUnaffiliatedOrPending(target)) return true
  const active = target.tenantRoles.filter(role => role.isActive)
  return active.length > 0 && active.every(role => isGeoInScope(scope, role))
}
