import { Injectable } from "@nestjs/common"
import { PrismaService } from "../../prisma/prisma.service.js"
import type {
  AuthenticatedUser,
  TenantRoleAssignment,
  TenantScope,
} from "../interfaces/authenticated-user.interface.js"
import { resolveTenantScope } from "../utils/tenant-scope.util.js"

type AssignmentRow = Omit<TenantRoleAssignment, "isActive">

@Injectable()
export class TenantScopeService {
  constructor(private readonly prisma: PrismaService) {}

  async loadUserContext(userId: string): Promise<{
    permissions: string[]
    tenantRoles: TenantRoleAssignment[]
    scope: TenantScope
  }> {
    // Runs on every authenticated request. One joined statement replaces the five an ORM include needs, and nothing is
    // cached, so a revoked role or permission stops working on the very next request.
    const assignments = await this.prisma.db.$queryRaw<AssignmentRow[]>`
      SELECT a."id", a."roleId", r."name" AS "roleName", a."stateId", a."districtId", a."ulbId", a."wardId",
             ARRAY(
               SELECT p."name"
               FROM "role_permissions" rp
               JOIN "permissions" p ON p."id" = rp."permissionId"
               WHERE rp."roleId" = a."roleId"
             ) AS "permissions"
      FROM "user_tenant_roles" a
      JOIN "roles" r ON r."id" = a."roleId"
      WHERE a."userId" = ${userId} AND a."isActive"
    `

    const permissionSet = new Set<string>()
    const tenantRoles: TenantRoleAssignment[] = assignments.map(a => {
      for (const name of a.permissions) permissionSet.add(name)
      return { ...a, isActive: true }
    })

    return {
      permissions: [...permissionSet],
      tenantRoles,
      scope: resolveTenantScope(tenantRoles),
    }
  }

  getScopeFromUser(user: AuthenticatedUser): TenantScope {
    return resolveTenantScope(user.tenantRoles)
  }
}
