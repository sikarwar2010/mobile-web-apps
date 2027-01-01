import { createHash } from "node:crypto"
import { Prisma } from "@workspace/database"
import type {
  AuthenticatedUser,
  TenantGeo,
  TenantRoleAssignment,
  TenantScope,
} from "../interfaces/authenticated-user.interface.js"

const FIELD_ROLE_NAMES = new Set(["SURVEYOR", "FIELD_SUPERVISOR", "QC_SUPERVISOR"])

/** Platform-wide access is only for an active ADMIN assignment with no geography. */
export function isGlobalAdminAssignment(role: TenantRoleAssignment): boolean {
  return role.isActive && role.roleName === "ADMIN" && !role.stateId && !role.districtId && !role.ulbId && !role.wardId
}

export function isFieldRoleName(roleName: string): boolean {
  return FIELD_ROLE_NAMES.has(roleName)
}

function hasNoGeography(role: Pick<TenantRoleAssignment, "stateId" | "districtId" | "ulbId" | "wardId">): boolean {
  return !role.stateId && !role.districtId && !role.ulbId && !role.wardId
}

export function resolveTenantScope(roles: TenantRoleAssignment[]): TenantScope {
  const active = roles.filter(r => r.isActive)
  const scope: TenantScope = {
    isGlobal: false,
    stateIds: [],
    districtIds: [],
    ulbIds: [],
    wardIds: [],
    parentStateIds: [],
    parentDistrictIds: [],
    parentUlbIds: [],
  }

  for (const role of active) {
    if (hasNoGeography(role)) {
      // Geo-less field roles, pending users and department roles get no data.
      if (isGlobalAdminAssignment(role)) {
        scope.isGlobal = true
      }
      continue
    }
    if (role.wardId) {
      scope.wardIds.push(role.wardId)
      // Parents are guard-only so query filters like districtId/ulbId do not 403
      if (role.ulbId) scope.parentUlbIds.push(role.ulbId)
      if (role.districtId) scope.parentDistrictIds.push(role.districtId)
      if (role.stateId) scope.parentStateIds.push(role.stateId)
    } else if (role.ulbId) {
      scope.ulbIds.push(role.ulbId)
      if (role.districtId) scope.parentDistrictIds.push(role.districtId)
      if (role.stateId) scope.parentStateIds.push(role.stateId)
    } else if (role.districtId) {
      scope.districtIds.push(role.districtId)
      if (role.stateId) scope.parentStateIds.push(role.stateId)
    } else if (role.stateId) {
      scope.stateIds.push(role.stateId)
    }
  }

  scope.stateIds = [...new Set(scope.stateIds)]
  scope.districtIds = [...new Set(scope.districtIds)]
  scope.ulbIds = [...new Set(scope.ulbIds)]
  scope.wardIds = [...new Set(scope.wardIds)]
  scope.parentStateIds = [...new Set(scope.parentStateIds)]
  scope.parentDistrictIds = [...new Set(scope.parentDistrictIds)]
  scope.parentUlbIds = [...new Set(scope.parentUlbIds)]

  return scope
}

/**
 * Builds a Prisma tenant filter for Survey (or any model with stateId/districtId/ulbId/wardId).
 * Returns undefined when global (no filter). Returns impossible filter when no scope.
 *
 * The filter is always nested under `AND` so callers can spread it next to their own
 * `OR` (search) or `id` (selection) keys without the later key replacing the tenant check.
 * Callers must not add a sibling `AND` key after spreading; put extra clauses inside an `AND` array instead.
 */
export function buildTenantWhere(scope: TenantScope): Prisma.SurveyWhereInput | undefined {
  if (scope.isGlobal) return undefined

  const or: Prisma.SurveyWhereInput[] = []
  if (scope.wardIds.length) or.push({ wardId: { in: scope.wardIds } })
  if (scope.ulbIds.length) or.push({ ulbId: { in: scope.ulbIds } })
  if (scope.districtIds.length) or.push({ districtId: { in: scope.districtIds } })
  if (scope.stateIds.length) or.push({ stateId: { in: scope.stateIds } })

  if (!or.length) {
    return { AND: [{ id: "__no_access__" }] }
  }

  return { AND: [{ OR: or }] }
}

/**
 * The same filter as `buildTenantWhere`, for raw statements on the surveys table.
 * Use it together with `"deletedAt" IS NULL`; every value is a bound parameter.
 */
export function buildTenantSql(scope: TenantScope): Prisma.Sql {
  if (scope.isGlobal) return Prisma.sql`TRUE`
  const or: Prisma.Sql[] = []
  if (scope.wardIds.length) or.push(Prisma.sql`"wardId" IN (${Prisma.join(scope.wardIds)})`)
  if (scope.ulbIds.length) or.push(Prisma.sql`"ulbId" IN (${Prisma.join(scope.ulbIds)})`)
  if (scope.districtIds.length) or.push(Prisma.sql`"districtId" IN (${Prisma.join(scope.districtIds)})`)
  if (scope.stateIds.length) or.push(Prisma.sql`"stateId" IN (${Prisma.join(scope.stateIds)})`)
  return or.length ? Prisma.sql`(${Prisma.join(or, " OR ")})` : Prisma.sql`FALSE`
}

/**
 * Cache key part for data that depends only on `buildTenantWhere`. Two callers share it only when they may read
 * exactly the same surveys.
 */
export function tenantScopeKey(scope: TenantScope): string {
  if (scope.isGlobal) return "all"
  const parts = [scope.stateIds, scope.districtIds, scope.ulbIds, scope.wardIds].map(ids => [...ids].sort())
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32)
}

/** Whether an assignment's geographic scope covers the target geo. */
export function assignmentCoversGeo(role: TenantRoleAssignment, geo: TenantGeo): boolean {
  if (!role.isActive) return false
  if (hasNoGeography(role)) {
    return isGlobalAdminAssignment(role)
  }

  if (role.wardId) {
    return Boolean(geo.wardId && geo.wardId === role.wardId)
  }
  if (role.ulbId) {
    return Boolean(geo.ulbId && geo.ulbId === role.ulbId)
  }
  if (role.districtId) {
    return Boolean(geo.districtId && geo.districtId === role.districtId)
  }
  if (role.stateId) {
    return Boolean(geo.stateId && geo.stateId === role.stateId)
  }
  return false
}

/**
 * Permission check bound to the tenant of the target resource.
 * An ADMIN role in Ward A does NOT grant admin permission in Ward B.
 */
export function userHasPermissionInTenant(user: AuthenticatedUser, permission: string, geo: TenantGeo): boolean {
  return user.tenantRoles.some(
    role => role.isActive && role.permissions.includes(permission) && assignmentCoversGeo(role, geo)
  )
}

/** True when an assignment without any geography (platform-wide) grants the permission. */
export function userHasGlobalPermission(user: AuthenticatedUser, permission: string): boolean {
  return userHasPermissionInTenant(user, permission, {})
}

/** True when the user has any active tenant role named ADMIN. */
export function userHasAdminRole(user: AuthenticatedUser): boolean {
  return user.tenantRoles.some(role => role.isActive && role.roleName === "ADMIN")
}

export function userHasAnyPermissionInTenant(user: AuthenticatedUser, permissions: string[], geo: TenantGeo): boolean {
  return permissions.some(p => userHasPermissionInTenant(user, p, geo))
}

/**
 * Whether a stored record (survey, ward, role assignment) lies inside the scope.
 * Mirrors `buildTenantWhere`: parent geos never count, so an allotment in ULB A
 * does not reach ULB B of the same district. Use this for every resource check.
 */
export function isGeoInScope(scope: TenantScope, geo: TenantGeo): boolean {
  if (scope.isGlobal) return true
  return Boolean(
    (geo.wardId && scope.wardIds.includes(geo.wardId)) ||
    (geo.ulbId && scope.ulbIds.includes(geo.ulbId)) ||
    (geo.districtId && scope.districtIds.includes(geo.districtId)) ||
    (geo.stateId && scope.stateIds.includes(geo.stateId))
  )
}

/**
 * Whether a request may carry these geo filters (TenantGuard). A caller may name the parents of an
 * allotment ("district + ULB" from a ward supervisor's header), so the most specific geo may also
 * match a parent. The repository filter still decides which rows come back: this is not a resource check.
 */
export function canAccessTenant(scope: TenantScope, geo: TenantGeo): boolean {
  if (isGeoInScope(scope, geo)) return true
  if (geo.wardId) return false
  if (geo.ulbId) return scope.parentUlbIds.includes(geo.ulbId)
  if (geo.districtId) return scope.parentDistrictIds.includes(geo.districtId)
  return Boolean(geo.stateId && scope.parentStateIds.includes(geo.stateId))
}

export function buildStateTenantWhere(scope: TenantScope): Prisma.StateWhereInput | undefined {
  if (scope.isGlobal) return undefined
  if (scope.stateIds.length || scope.districtIds.length || scope.ulbIds.length || scope.wardIds.length) {
    const ids = new Set(scope.stateIds)
    if (ids.size) return { id: { in: [...ids] } }
  }
  return { id: "__no_access__" }
}

/**
 * Roles a given actor role may grant (ceiling).
 * Department roles (DEPT_*) are no longer grantable — existing assignments remain valid.
 */
export const ROLE_GRANT_CEILINGS: Record<string, string[]> = {
  ADMIN: ["ADMIN", "QC_SUPERVISOR", "FIELD_SUPERVISOR", "SURVEYOR", "PENDING_APPROVAL"],
  FIELD_SUPERVISOR: ["SURVEYOR", "PENDING_APPROVAL"],
  QC_SUPERVISOR: [],
  SURVEYOR: [],
  PENDING_APPROVAL: [],
  DEPT_ADMIN: [],
  DEPT_CLERK: [],
  DEPT_OPERATOR: [],
}

export const DEPARTMENT_ROLE_NAMES = new Set(["DEPT_ADMIN", "DEPT_CLERK", "DEPT_OPERATOR"])

export function isDepartmentRole(roleName: string): boolean {
  return DEPARTMENT_ROLE_NAMES.has(roleName)
}

export function canGrantRole(actorRoleNames: string[], targetRoleName: string): boolean {
  // Stop new municipal department role assignment for every actor, including ADMIN.
  if (DEPARTMENT_ROLE_NAMES.has(targetRoleName)) {
    return false
  }
  for (const actorRole of actorRoleNames) {
    const allowed = ROLE_GRANT_CEILINGS[actorRole]
    if (allowed?.includes(targetRoleName)) return true
  }
  return false
}
