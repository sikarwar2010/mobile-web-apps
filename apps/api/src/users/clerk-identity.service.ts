import { Injectable, Logger, UnauthorizedException } from "@nestjs/common"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { RoleProvisioningService } from "../common/services/role-provisioning.service.js"
import { TenantScopeService } from "../common/services/tenant-scope.service.js"
import { prismaErrorCode } from "../common/utils/prisma-error.util.js"
import { PrismaService } from "../prisma/prisma.service.js"
import { isPendingClerkUserId, normalizeEmail } from "./pending-clerk-id.util.js"
import { UsersRepository } from "./users.repository.js"

export type LocalUserRecord = {
  id: string
  clerkUserId: string
  email: string
  fullName: string
  phone: string | null
  isActive: boolean
  lastLoginAt?: Date | null
}

export type ResolveLocalUserInput = {
  clerkUserId: string
  email: string
  fullName: string
  phone: string | null
  profileFetched: boolean
  emailVerified?: boolean
  /** Log-safe Clerk verification summary. Never tokens. */
  verificationDetail?: string
  /** False skips the lastLoginAt write when the Clerk profile is still inside the sync TTL. */
  touchLogin?: boolean
  /** Already loaded row. `null` means the lookup ran and found nobody. */
  existing?: LocalUserRecord | null
  clerkInstance?: "admin" | "portal"
}

export type ClerkBackendFailureKind = "not_found" | "rate_limited" | "transient"

const DISABLED_MESSAGE = "Your account has been disabled. Please contact the system administrator."
const LINKED_MESSAGE =
  "This email is already linked to a different Clerk account. Sign in with the original account or contact an administrator."

function readStatus(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined
  if ("status" in err && typeof err.status === "number") return err.status
  if ("statusCode" in err && typeof err.statusCode === "number") return err.statusCode
  return undefined
}

/** Classify Clerk Backend API failures so a 404 can disable access without treating outages as deletion. */
export function classifyClerkBackendError(err: unknown): ClerkBackendFailureKind {
  const status = readStatus(err)
  if (status === 404) return "not_found"
  if (status === 429) return "rate_limited"
  const message = err instanceof Error ? err.message : String(err)
  if (/not found|resource_not_found/i.test(message)) return "not_found"
  if (/rate.?limit|too many requests/i.test(message)) return "rate_limited"
  return "transient"
}

@Injectable()
export class ClerkIdentityService {
  private readonly logger = new Logger(ClerkIdentityService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantScopeService: TenantScopeService,
    private readonly roleProvisioning: RoleProvisioningService,
    private readonly usersRepository: UsersRepository
  ) {}

  async findByClerkUserId(clerkUserId: string): Promise<LocalUserRecord | null> {
    return this.prisma.db.user.findUnique({ where: { clerkUserId } })
  }

  async deactivateConfirmedClerkAbsence(user: LocalUserRecord, source: string): Promise<void> {
    await this.usersRepository.deactivateIdentity({
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      clerkUserId: user.clerkUserId,
      actorId: null,
      source,
    })
  }

  async resolveLocalUser(input: ResolveLocalUserInput): Promise<AuthenticatedUser> {
    const now = new Date()
    const touchLogin = input.touchLogin !== false
    const verifiedClerkUserId = input.clerkUserId
    let existing = input.existing !== undefined ? input.existing : await this.findByClerkUserId(verifiedClerkUserId)

    const normalizedEmail = input.profileFetched && input.email ? normalizeEmail(input.email) : (existing?.email ?? "")

    if (!existing && normalizedEmail) {
      const byEmail = await this.prisma.db.user.findUnique({ where: { email: normalizedEmail } })
      if (byEmail) {
        existing = await this.claimOrRejectEmailMatch({
          byEmail,
          verifiedClerkUserId,
          input,
          normalizedEmail,
          now,
        })
      }
    }

    if (!existing && (!input.profileFetched || !input.email.includes("@"))) {
      this.logger.warn(`Refusing JIT create without a Clerk email for ${verifiedClerkUserId}`)
      throw new UnauthorizedException("Unable to resolve your account profile. Please try again.")
    }

    const email = input.profileFetched && input.email ? normalizeEmail(input.email) : (existing?.email ?? "")
    if (!existing && !email.includes("@")) {
      this.logger.warn(`Refusing JIT create without a Clerk email for ${verifiedClerkUserId}`)
      throw new UnauthorizedException("Unable to resolve your account profile. Please try again.")
    }
    const fullName =
      input.profileFetched && input.fullName !== "User" ? input.fullName : (existing?.fullName ?? input.fullName)

    let user: LocalUserRecord
    if (existing) {
      const skipLoginWrite = !touchLogin && !input.profileFetched
      user = skipLoginWrite
        ? existing
        : await this.updateLogin(existing, {
            ...(input.profileFetched ? { email, fullName, phone: input.phone ?? undefined } : {}),
            lastLoginAt: now,
          })
    } else {
      user = await this.createProvisionedUser({
        clerkUserId: verifiedClerkUserId,
        email,
        fullName,
        phone: input.phone,
        lastLoginAt: now,
      })
    }

    if (user.clerkUserId !== verifiedClerkUserId) {
      this.logger.warn(
        `Identity invariant failed: verified=${verifiedClerkUserId} profile=${user.clerkUserId} lookup=clerkUserId`
      )
      throw new UnauthorizedException("Unable to resolve your account profile. Please try again.")
    }

    if (!user.isActive) {
      throw new UnauthorizedException(DISABLED_MESSAGE)
    }

    const bootstrapped = await this.roleProvisioning.ensureBootstrapAdmin(user.id, user.clerkUserId)
    let ctx = await this.tenantScopeService.loadUserContext(user.id)
    // Only an account without any active role needs the pending one, so a normal request skips that lookup.
    if (!bootstrapped && ctx.tenantRoles.length === 0) {
      await this.roleProvisioning.ensurePendingApproval(user.id)
      ctx = await this.tenantScopeService.loadUserContext(user.id)
    }

    return {
      id: user.id,
      clerkUserId: user.clerkUserId,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      isActive: user.isActive,
      permissions: ctx.permissions,
      tenantRoles: ctx.tenantRoles,
    }
  }

  /**
   * An email that already belongs to another account stays there. This person keeps the previous one and keeps
   * working, because access depends on the Clerk user id and not on the email.
   */
  private async updateLogin(
    existing: LocalUserRecord,
    data: { email?: string; fullName?: string; phone?: string; lastLoginAt: Date }
  ): Promise<LocalUserRecord> {
    const where = { id: existing.id }
    try {
      return await this.prisma.db.user.update({ where, data })
    } catch (err) {
      if (prismaErrorCode(err) !== "P2002") throw err
      this.logger.warn(`Kept the previous email of user ${existing.id}: the new Clerk email belongs to another account`)
      return this.prisma.db.user.update({ where, data: { ...data, email: undefined } })
    }
  }

  private async claimOrRejectEmailMatch(args: {
    byEmail: LocalUserRecord
    verifiedClerkUserId: string
    input: ResolveLocalUserInput
    normalizedEmail: string
    now: Date
  }): Promise<LocalUserRecord> {
    const { byEmail, verifiedClerkUserId, input, normalizedEmail, now } = args
    if (!byEmail.isActive) {
      throw new UnauthorizedException(DISABLED_MESSAGE)
    }

    const emailVerified = Boolean(input.emailVerified)
    const pendingAccount = isPendingClerkUserId(byEmail.clerkUserId)

    if (pendingAccount && !emailVerified) {
      this.logger.warn(
        `Refusing pending account claim without verified email: verified=${verifiedClerkUserId} ` +
          `databaseUserId=${byEmail.id} ${input.verificationDetail ?? ""}`
      )
      throw new UnauthorizedException("Verify your email address before you sign in, then try again.")
    }

    if (pendingAccount && emailVerified && byEmail.clerkUserId !== verifiedClerkUserId) {
      const previousClerkUserId = byEmail.clerkUserId
      const claimed = await this.prisma.db.user.update({
        where: { id: byEmail.id },
        data: {
          clerkUserId: verifiedClerkUserId,
          ...(input.profileFetched
            ? {
                email: normalizedEmail,
                fullName: input.fullName !== "User" ? input.fullName : (byEmail.fullName ?? input.fullName),
                phone: input.phone ?? byEmail.phone,
              }
            : {}),
          lastLoginAt: now,
        },
      })
      this.logger.log(
        `Claimed pending user ${byEmail.id} clerkUserId ${previousClerkUserId} → ${verifiedClerkUserId} lookup=pending-email`
      )
      return claimed
    }

    if (byEmail.clerkUserId !== verifiedClerkUserId) {
      this.logger.warn(
        `Refusing live email identity merge: verified=${verifiedClerkUserId} ` +
          `existing=${byEmail.clerkUserId} databaseUserId=${byEmail.id} lookup=email ` +
          (input.verificationDetail ?? "")
      )
      throw new UnauthorizedException(LINKED_MESSAGE)
    }

    return byEmail
  }

  private async createProvisionedUser(data: {
    clerkUserId: string
    email: string
    fullName: string
    phone: string | null
    lastLoginAt: Date
  }): Promise<LocalUserRecord> {
    try {
      return await this.prisma.db.$transaction(async tx => {
        const created = await tx.user.create({
          data: {
            clerkUserId: data.clerkUserId,
            email: data.email,
            fullName: data.fullName,
            phone: data.phone,
            lastLoginAt: data.lastLoginAt,
          },
        })
        await tx.securityAudit.create({
          data: {
            action: "USER_PROVISIONED",
            actorId: created.id,
            targetType: "User",
            targetId: created.id,
            newValue: {
              clerkUserId: created.clerkUserId,
              email: created.email,
              source: "jit-login",
            },
          },
        })
        return created
      })
    } catch (err) {
      if (prismaErrorCode(err) !== "P2002") {
        throw err
      }
      const winner = await this.findByClerkUserId(data.clerkUserId)
      if (winner) {
        this.logger.log(`Concurrent JIT create resolved to existing user ${winner.id}`)
        return winner
      }
      throw new UnauthorizedException(LINKED_MESSAGE)
    }
  }
}
