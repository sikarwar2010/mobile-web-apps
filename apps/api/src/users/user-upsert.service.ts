import { BadRequestException, ForbiddenException, Injectable, Logger } from "@nestjs/common"
import type { Prisma } from "@workspace/database"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { RoleProvisioningService } from "../common/services/role-provisioning.service.js"
import { prismaErrorCode } from "../common/utils/prisma-error.util.js"
import { canGrantRole } from "../common/utils/tenant-scope.util.js"
import { PrismaService } from "../prisma/prisma.service.js"
import { isPendingClerkUserId, normalizeEmail, pendingClerkUserId } from "./pending-clerk-id.util.js"
import { canManageUser } from "./user-access.util.js"

/** Field roles need State/District/ULB. An import file has none, and a role without geography is platform-wide. */
const GEO_REQUIRED_ROLES = new Set(["SURVEYOR", "FIELD_SUPERVISOR", "QC_SUPERVISOR"])
const OUT_OF_SCOPE = "This account holds roles outside your tenant scope"

const existingUserInclude = {
  tenantRoles: {
    where: { isActive: true },
    select: {
      isActive: true,
      stateId: true,
      districtId: true,
      ulbId: true,
      wardId: true,
      role: { select: { name: true } },
    },
  },
} satisfies Prisma.UserInclude

type ExistingUser = Prisma.UserGetPayload<{ include: typeof existingUserInclude }>
const IMPORTABLE_ROLES = new Set(["PENDING_APPROVAL", "SURVEYOR", "FIELD_SUPERVISOR", "QC_SUPERVISOR", "ADMIN"])

export type UpsertUserSource = "clerk-sync" | "file-import" | "auth"

export type UpsertUserInput = {
  email: string
  /** Real Clerk user id when known. Omit for email-first imports. */
  clerkUserId?: string | null
  fullName?: string | null
  phone?: string | null
  /** Optional role from file import (not used by Clerk sync). */
  roleName?: string | null
  source: UpsertUserSource
  /** Clerk proved the user owns `email`. Required before a Clerk identity may take over a pending account. */
  emailVerified?: boolean
  /** Actor performing import (required when roleName is set). */
  actor?: AuthenticatedUser
}

export type UpsertUserResult = {
  action: "created" | "updated" | "skipped"
  userId: string
  clerkUserId: string
  email: string
  warnings: string[]
}

@Injectable()
export class UserUpsertService {
  private readonly logger = new Logger(UserUpsertService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly roleProvisioning: RoleProvisioningService
  ) {}

  async upsert(input: UpsertUserInput): Promise<UpsertUserResult> {
    const email = normalizeEmail(input.email)
    if (!email || !email.includes("@")) {
      throw new BadRequestException("A valid email is required")
    }

    const warnings: string[] = []
    const realClerkId = input.clerkUserId?.trim() || null
    if (realClerkId && isPendingClerkUserId(realClerkId)) {
      throw new BadRequestException("Invalid Clerk user id")
    }

    const existing = await this.findExisting(realClerkId, email)
    if (existing) {
      if (input.source === "file-import" && input.actor && !canManageUser(input.actor, existing)) {
        throw new ForbiddenException(OUT_OF_SCOPE)
      }
      if (this.isUnprovenPendingClaim(input, realClerkId, existing)) {
        this.logger.warn(`Pending account id=${existing.id} not linked: Clerk email is unverified`)
        return {
          action: "skipped",
          userId: existing.id,
          clerkUserId: existing.clerkUserId,
          email: existing.email,
          warnings: ["Clerk email is not verified — the pending account was not linked"],
        }
      }
      if (this.isLiveClerkIdentityConflict(realClerkId, existing)) {
        this.logger.warn(
          `Skipping upsert for ${email}: live clerkUserId ${existing.clerkUserId} already owns this email`
        )
        return {
          action: "skipped",
          userId: existing.id,
          clerkUserId: existing.clerkUserId,
          email: existing.email,
          warnings: ["Email is already linked to a different Clerk account — profile was not merged"],
        }
      }
    }
    const fullName = this.pickNonEmpty(input.fullName, existing?.fullName) ?? email.split("@")[0] ?? "User"
    const phone = this.pickOptionalPhone(input.phone, existing?.phone)
    const clerkUserId = realClerkId ?? existing?.clerkUserId ?? pendingClerkUserId(email)

    if (!existing) {
      try {
        const created = await this.prisma.db.user.create({
          data: {
            clerkUserId,
            email,
            fullName,
            phone,
            isActive: true,
          },
        })
        await this.applyAccess(created.id, [], input, warnings)
        this.logger.log(`User upsert created id=${created.id} source=${input.source}`)
        return {
          action: "created",
          userId: created.id,
          clerkUserId: created.clerkUserId,
          email: created.email,
          warnings,
        }
      } catch (err) {
        if (prismaErrorCode(err) !== "P2002") {
          throw err
        }
        const winner = await this.findExisting(realClerkId, email)
        if (!winner) {
          throw err
        }
        this.logger.log(`Concurrent user upsert resolved to existing user ${winner.id}`)
        return this.upsert(input)
      }
    }

    const patch: {
      email?: string
      fullName?: string
      phone?: string | null
      clerkUserId?: string
    } = {}

    if (email && email !== existing.email) {
      patch.email = email
    }
    if (fullName && fullName !== existing.fullName) {
      patch.fullName = fullName
    }
    if (phone !== undefined && phone !== existing.phone) {
      patch.phone = phone
    }
    if (realClerkId && realClerkId !== existing.clerkUserId) {
      if (!isPendingClerkUserId(existing.clerkUserId) && existing.clerkUserId !== realClerkId) {
        warnings.push(`Existing clerkUserId retained (${existing.clerkUserId}); incoming id ignored`)
      } else {
        patch.clerkUserId = realClerkId
      }
    }

    // Never flip isActive false on sync/import — preserve admin disables.
    const updated =
      Object.keys(patch).length > 0
        ? await this.prisma.db.user.update({ where: { id: existing.id }, data: patch })
        : existing

    await this.applyAccess(updated.id, existing.tenantRoles, input, warnings)

    this.logger.log(`User upsert updated id=${updated.id} source=${input.source}`)
    return {
      action: "updated",
      userId: updated.id,
      clerkUserId: updated.clerkUserId,
      email: updated.email,
      warnings,
    }
  }

  /**
   * Preview match + validation without writing (for import dry-run).
   */
  async preview(input: UpsertUserInput): Promise<{
    status: "ok" | "warn" | "error"
    action: "create" | "update"
    message: string
    warnings: string[]
  }> {
    const warnings: string[] = []
    try {
      const email = normalizeEmail(input.email)
      if (!email || !email.includes("@")) {
        return { status: "error", action: "create", message: "Valid email is required", warnings }
      }
      const realClerkId = input.clerkUserId?.trim() || null
      if (realClerkId && isPendingClerkUserId(realClerkId)) {
        return { status: "error", action: "create", message: "Invalid Clerk user id", warnings }
      }

      const existing = await this.findExisting(realClerkId, email)
      const action = existing ? ("update" as const) : ("create" as const)
      if (existing && input.actor && !canManageUser(input.actor, existing)) {
        return { status: "error", action, message: OUT_OF_SCOPE, warnings }
      }
      if (existing && this.isLiveClerkIdentityConflict(realClerkId, existing)) {
        return {
          status: "error",
          action,
          message: "Email is already linked to a different Clerk account",
          warnings,
        }
      }

      if (!realClerkId) {
        warnings.push("No Clerk id — will use pending: placeholder until first sign-in")
      }

      if (input.roleName) {
        const roleCheck = this.validateImportRole(input.roleName, input.actor)
        if (roleCheck.error) {
          return { status: "error", action, message: roleCheck.error, warnings }
        }
        warnings.push(...roleCheck.warnings)
      } else if (input.source === "file-import") {
        warnings.push("No role column — will assign PENDING_APPROVAL if user has no active role")
      }

      if (existing && !existing.isActive) {
        warnings.push("User is disabled — import will not reactivate them")
      }

      const status = warnings.length ? ("warn" as const) : ("ok" as const)
      return {
        status,
        action,
        message: existing ? `Will update existing user (${existing.email})` : "Will create new user",
        warnings,
      }
    } catch (err) {
      return {
        status: "error",
        action: "create",
        message: err instanceof Error ? err.message : "Preview failed",
        warnings,
      }
    }
  }

  /**
   * A pending account already carries the role an admin gave to an email address. Clerk sync and webhooks
   * may bind it to a Clerk user only when Clerk verified that the user owns the address.
   */
  private isUnprovenPendingClaim(input: UpsertUserInput, realClerkId: string | null, existing: ExistingUser): boolean {
    return (
      input.source === "clerk-sync" &&
      realClerkId !== null &&
      isPendingClerkUserId(existing.clerkUserId) &&
      input.emailVerified !== true
    )
  }

  /** Email may claim only a pending: placeholder. A live Clerk id is never overwritten by address match. */
  private isLiveClerkIdentityConflict(realClerkId: string | null, existing: ExistingUser): boolean {
    return realClerkId !== null && existing.clerkUserId !== realClerkId && !isPendingClerkUserId(existing.clerkUserId)
  }

  private async findExisting(clerkUserId: string | null, email: string): Promise<ExistingUser | null> {
    if (clerkUserId) {
      const byClerk = await this.prisma.db.user.findUnique({ where: { clerkUserId }, include: existingUserInclude })
      if (byClerk) return byClerk
    }
    return this.prisma.db.user.findUnique({ where: { email }, include: existingUserInclude })
  }

  private async applyAccess(
    userId: string,
    activeRoles: ExistingUser["tenantRoles"],
    input: UpsertUserInput,
    warnings: string[]
  ): Promise<void> {
    if (input.source === "file-import" && input.roleName?.trim()) {
      await this.assignImportRole(userId, activeRoles, input.roleName.trim(), input.actor, warnings)
      return
    }

    // Sync / auth / import without role: ensure PENDING if no active role
    await this.roleProvisioning.ensurePendingApproval(userId)
  }

  private validateImportRole(
    roleNameRaw: string,
    actor: AuthenticatedUser | undefined
  ): { error?: string; warnings: string[] } {
    const warnings: string[] = []
    const roleName = roleNameRaw.trim().toUpperCase()
    if (!IMPORTABLE_ROLES.has(roleName)) {
      return { error: `Unknown role "${roleNameRaw}"`, warnings }
    }
    if (!actor) {
      return { error: "Actor required to assign roles on import", warnings }
    }
    const actorRoleNames = actor.tenantRoles.filter(r => r.isActive).map(r => r.roleName)
    if (!canGrantRole(actorRoleNames, roleName)) {
      return { error: `Your role cannot grant ${roleName}`, warnings }
    }
    if (GEO_REQUIRED_ROLES.has(roleName)) {
      warnings.push(`${roleName} needs geography — the user waits in Pending Approval until you assign a location`)
    }
    return { warnings }
  }

  private async assignImportRole(
    userId: string,
    activeRoles: ExistingUser["tenantRoles"],
    roleNameRaw: string,
    actor: AuthenticatedUser | undefined,
    warnings: string[]
  ): Promise<void> {
    const check = this.validateImportRole(roleNameRaw, actor)
    if (check.error) throw new ForbiddenException(check.error)
    warnings.push(...check.warnings)

    const roleName = roleNameRaw.trim().toUpperCase()
    if (GEO_REQUIRED_ROLES.has(roleName)) {
      if (activeRoles.some(assignment => assignment.role.name !== "PENDING_APPROVAL")) {
        warnings.push("Existing role and location kept — change them from the user page")
        return
      }
      await this.prisma.db.user.update({ where: { id: userId }, data: { requestedRole: roleName } })
      await this.roleProvisioning.ensurePendingApproval(userId)
      return
    }

    const role = await this.prisma.db.role.findUnique({ where: { name: roleName } })
    if (!role) throw new BadRequestException(`Role ${roleName} not found — run db seed`)

    const assignedBy = actor!.id
    await this.prisma.db.$transaction([
      this.prisma.db.userTenantRole.updateMany({
        where: { userId, isActive: true },
        data: { isActive: false, deactivatedAt: new Date(), deactivatedBy: assignedBy },
      }),
      this.prisma.db.userTenantRole.create({
        data: { userId, roleId: role.id, assignedBy, isActive: true },
      }),
    ])
  }

  private pickNonEmpty(incoming: string | null | undefined, existing: string | null | undefined): string | null {
    const value = incoming?.trim()
    if (value) return value
    return existing?.trim() || null
  }

  private pickOptionalPhone(
    incoming: string | null | undefined,
    existing: string | null | undefined
  ): string | null | undefined {
    if (incoming === undefined) return existing
    const value = incoming?.trim()
    if (!value) return existing ?? null
    return value
  }
}
