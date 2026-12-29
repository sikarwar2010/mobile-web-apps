import type { Prisma } from "@workspace/database"
import type { TenantRolePayload } from "@workspace/jobs"

interface TenantScope {
  isGlobal: boolean
  stateIds: string[]
  districtIds: string[]
  ulbIds: string[]
  wardIds: string[]
}

function hasNoGeography(role: TenantRolePayload): boolean {
  return !role.stateId && !role.districtId && !role.ulbId && !role.wardId
}

function isGlobalAdminAssignment(role: TenantRolePayload): boolean {
  return role.isActive && role.roleName === "ADMIN" && hasNoGeography(role)
}

export function resolveTenantScope(roles: TenantRolePayload[]): TenantScope {
  const active = roles.filter((role) => role.isActive)
  const scope: TenantScope = {
    isGlobal: false,
    stateIds: [],
    districtIds: [],
    ulbIds: [],
    wardIds: [],
  }

  for (const role of active) {
    if (hasNoGeography(role)) {
      if (isGlobalAdminAssignment(role)) {
        scope.isGlobal = true
      }
      continue
    }
    if (role.wardId) {
      scope.wardIds.push(role.wardId)
    } else if (role.ulbId) {
      scope.ulbIds.push(role.ulbId)
    } else if (role.districtId) {
      scope.districtIds.push(role.districtId)
    } else if (role.stateId) {
      scope.stateIds.push(role.stateId)
    }
  }

  scope.stateIds = [...new Set(scope.stateIds)]
  scope.districtIds = [...new Set(scope.districtIds)]
  scope.ulbIds = [...new Set(scope.ulbIds)]
  scope.wardIds = [...new Set(scope.wardIds)]

  return scope
}

export function buildTenantWhere(scope: TenantScope): Prisma.SurveyWhereInput | undefined {
  if (scope.isGlobal) return undefined
  const or: Prisma.SurveyWhereInput[] = []
  if (scope.wardIds.length) or.push({ wardId: { in: scope.wardIds } })
  if (scope.ulbIds.length) or.push({ ulbId: { in: scope.ulbIds } })
  if (scope.districtIds.length) or.push({ districtId: { in: scope.districtIds } })
  if (scope.stateIds.length) or.push({ stateId: { in: scope.stateIds } })
  // Nested under AND so a caller's later `OR` (search) or `id` (selection) key cannot replace it.
  return or.length ? { AND: [{ OR: or }] } : { AND: [{ id: "__no_access__" }] }
}

/** Whether a row's resolved geography lies inside the scope. Parents never count. */
export function isGeoInScope(
  scope: TenantScope,
  geo: { stateId?: string | null; districtId?: string | null; ulbId?: string | null; wardId?: string | null }
): boolean {
  if (scope.isGlobal) return true
  return Boolean(
    (geo.wardId && scope.wardIds.includes(geo.wardId)) ||
    (geo.ulbId && scope.ulbIds.includes(geo.ulbId)) ||
    (geo.districtId && scope.districtIds.includes(geo.districtId)) ||
    (geo.stateId && scope.stateIds.includes(geo.stateId))
  )
}
