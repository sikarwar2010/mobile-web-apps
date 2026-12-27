import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common"
import { PrismaService } from "../../prisma/prisma.service.js"
import type { AuthenticatedUser, TenantGeo } from "../interfaces/authenticated-user.interface.js"
import { canAccessTenant, isGeoInScope, resolveTenantScope } from "../utils/tenant-scope.util.js"

type GuardedRequest = {
  user?: AuthenticatedUser
  body?: Record<string, unknown>
  params?: Record<string, unknown>
  query?: Record<string, unknown>
}

const GEO_KEYS = ["stateId", "districtId", "ulbId", "wardId"] as const

/**
 * Optional body/params geo check when stateId/districtId/ulbId/wardId are present.
 * Controllers should still enforce tenant filtering in repositories.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<GuardedRequest>()

    const user = request.user
    if (!user) return true

    const scope = resolveTenantScope(user.tenantRoles)
    if (scope.isGlobal) return true

    const geo: TenantGeo = {}
    for (const key of GEO_KEYS) {
      geo[key] = (request.body?.[key] ?? request.query?.[key] ?? request.params?.[key]) as string | undefined
    }
    if (!GEO_KEYS.some(key => geo[key])) return true

    if (canAccessTenant(scope, geo)) return true

    // A state or district assignment covers everything below it, but the request may name only the ULB or
    // ward. Look its parents up instead of requiring every client to send the whole chain.
    const lineage = await this.loadLineage(geo)
    if (lineage && isGeoInScope(scope, lineage)) return true

    throw new ForbiddenException("Access denied for the requested tenant scope")
  }

  /** Real parents of the most specific geography in the request; ids the caller sent for them are ignored. */
  private async loadLineage(geo: TenantGeo): Promise<TenantGeo | null> {
    const { wardId, ulbId, districtId } = geo
    if (wardId) {
      if (typeof wardId !== "string") return null
      const ward = await this.prisma.db.ward.findUnique({
        where: { id: wardId },
        select: { ulbId: true, ulb: { select: { districtId: true, district: { select: { stateId: true } } } } },
      })
      return ward
        ? { wardId, ulbId: ward.ulbId, districtId: ward.ulb.districtId, stateId: ward.ulb.district.stateId }
        : null
    }
    if (ulbId) {
      if (typeof ulbId !== "string") return null
      const ulb = await this.prisma.db.ulb.findUnique({
        where: { id: ulbId },
        select: { districtId: true, district: { select: { stateId: true } } },
      })
      return ulb ? { ulbId, districtId: ulb.districtId, stateId: ulb.district.stateId } : null
    }
    if (districtId) {
      if (typeof districtId !== "string") return null
      const district = await this.prisma.db.district.findUnique({
        where: { id: districtId },
        select: { stateId: true },
      })
      return district ? { districtId, stateId: district.stateId } : null
    }
    return null
  }
}
