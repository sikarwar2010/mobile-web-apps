import { createClerkClient } from "@clerk/backend"
import { BadRequestException, Injectable, Logger } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import { resolveClerkEmailVerification } from "../common/guards/clerk-email-verification.js"
import { clerkInstances } from "../common/guards/clerk-instance.js"
import { PrismaService } from "../prisma/prisma.service.js"
import { withClerkRateLimitRetry } from "./clerk-api-retry.js"
import { isPendingClerkUserId } from "./pending-clerk-id.util.js"
import { UserUpsertService } from "./user-upsert.service.js"
import { UsersRepository } from "./users.repository.js"

export type ClerkSyncSummary = {
  created: number
  updated: number
  skipped: number
  deactivated: number
  errors: Array<{ clerkUserId?: string; email?: string; message: string }>
  totalFetched: number
}

@Injectable()
export class ClerkUserSyncService {
  private readonly logger = new Logger(ClerkUserSyncService.name)

  constructor(
    private readonly configService: ConfigService,
    private readonly userUpsert: UserUpsertService,
    private readonly usersRepository: UsersRepository,
    private readonly prisma: PrismaService
  ) {}

  /**
   * Upserts every admin-instance Clerk user, then deactivates local users that Clerk no longer has.
   * @param actorClerkUserId the signed-in caller. If Clerk's list does not contain them, the configured key
   *   belongs to another Clerk instance and nobody is deactivated.
   */
  async syncFromClerk(actorClerkUserId: string): Promise<ClerkSyncSummary> {
    return this.runSync({ actorClerkUserId, requireActorInList: true })
  }

  /**
   * Periodic reconcile. Uses the same abort-before-deactivate rules as admin sync.
   * An empty Clerk list, a failed walk, or a 429 never deactivates local accounts.
   */
  async reconcileFromClerk(): Promise<ClerkSyncSummary> {
    return this.runSync({ actorClerkUserId: null, requireActorInList: false })
  }

  private async runSync(options: {
    actorClerkUserId: string | null
    requireActorInList: boolean
  }): Promise<ClerkSyncSummary> {
    const secretKey = this.configService.get<string>("CLERK_SECRET_KEY")
    if (!secretKey) {
      throw new BadRequestException("CLERK_SECRET_KEY is not configured")
    }

    const clerk = createClerkClient({ secretKey })
    const summary: ClerkSyncSummary = {
      created: 0,
      updated: 0,
      skipped: 0,
      deactivated: 0,
      errors: [],
      totalFetched: 0,
    }

    const seenClerkIds = new Set<string>()
    const limit = 100
    let offset = 0
    let totalCount = Number.POSITIVE_INFINITY
    let walkComplete = false

    try {
      while (offset < totalCount) {
        const page = await withClerkRateLimitRetry(() =>
          clerk.users.getUserList({ limit, offset, orderBy: "-created_at" })
        )
        totalCount = page.totalCount
        const users = page.data
        if (!users.length) break

        for (const clerkUser of users) {
          summary.totalFetched += 1
          seenClerkIds.add(clerkUser.id)

          if (clerkUser.banned) {
            const local = await this.prisma.db.user.findUnique({
              where: { clerkUserId: clerkUser.id },
              select: { id: true, email: true, fullName: true, clerkUserId: true, isActive: true },
            })
            if (local?.isActive) {
              const action = await this.usersRepository.deactivateIdentity({
                userId: local.id,
                email: local.email,
                fullName: local.fullName,
                clerkUserId: local.clerkUserId,
                actorId: null,
                source: "clerk-sync.banned",
              })
              if (action === "deactivated") summary.deactivated += 1
            } else {
              summary.skipped += 1
            }
            continue
          }

          const email =
            clerkUser.emailAddresses.find(e => e.id === clerkUser.primaryEmailAddressId)?.emailAddress ??
            clerkUser.emailAddresses[0]?.emailAddress

          if (!email) {
            summary.skipped += 1
            summary.errors.push({
              clerkUserId: clerkUser.id,
              message: "Skipped — no email address on Clerk user",
            })
            continue
          }

          const fullName =
            [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ").trim() || clerkUser.username || email
          const phone = clerkUser.primaryPhoneNumber?.phoneNumber ?? null

          try {
            const result = await this.userUpsert.upsert({
              clerkUserId: clerkUser.id,
              email,
              fullName,
              phone,
              source: "clerk-sync",
              emailVerified: resolveClerkEmailVerification(clerkUser).verified,
            })
            if (result.action === "created") summary.created += 1
            else if (result.action === "updated") summary.updated += 1
            else summary.skipped += 1
          } catch (err) {
            const message = err instanceof Error ? err.message : "Upsert failed"
            this.logger.warn(`Clerk sync failed for ${clerkUser.id}: ${message}`)
            summary.errors.push({ clerkUserId: clerkUser.id, email, message })
          }
        }

        offset += users.length
        if (users.length < limit) break
      }
      if (Number.isFinite(totalCount) && summary.totalFetched < totalCount) {
        this.logger.warn(
          `Clerk sync walk incomplete fetched=${summary.totalFetched} totalCount=${totalCount} — deactivation skipped`
        )
        summary.errors.push({
          message: "No local deactivations applied: the Clerk user list walk was incomplete.",
        })
        return summary
      }
      for (const portalUserId of await this.listPortalClerkUserIds()) seenClerkIds.add(portalUserId)
      walkComplete = true
    } catch (err) {
      const message = err instanceof Error ? err.message : "Clerk list failed"
      const status = typeof err === "object" && err !== null && "status" in err ? Number(err.status) : undefined
      this.logger.warn(`Clerk sync aborted before deactivation status=${status ?? "unknown"}: ${message}`)
      summary.errors.push({ message: `Sync aborted — no local deactivations applied (${message})` })
      return summary
    }

    if (walkComplete && summary.totalFetched === 0) {
      this.logger.error("Clerk sync: Clerk user list is empty — deactivation skipped")
      summary.errors.push({
        message: "No local deactivations applied: the Clerk user list is empty.",
      })
      return summary
    }

    if (
      walkComplete &&
      options.requireActorInList &&
      options.actorClerkUserId &&
      !seenClerkIds.has(options.actorClerkUserId)
    ) {
      this.logger.error("Clerk sync: signed-in admin is missing from the Clerk user list — deactivation skipped")
      summary.errors.push({
        message:
          "No local deactivations applied: your own account is not in the Clerk user list. Check that CLERK_SECRET_KEY belongs to the instance you signed in with.",
      })
      return summary
    }

    if (walkComplete) {
      const staleUsers = await this.prisma.db.user.findMany({
        where: {
          isActive: true,
          NOT: {
            OR: [{ clerkUserId: { startsWith: "pending:" } }, { clerkUserId: { in: [...seenClerkIds] } }],
          },
        },
        select: { id: true, email: true, fullName: true, clerkUserId: true },
      })

      for (const stale of staleUsers) {
        if (isPendingClerkUserId(stale.clerkUserId)) continue
        const action = await this.usersRepository.deactivateIdentity({
          userId: stale.id,
          email: stale.email,
          fullName: stale.fullName,
          clerkUserId: stale.clerkUserId,
          actorId: null,
          source: "clerk-sync.absent",
        })
        if (action === "deactivated") {
          summary.deactivated += 1
        }
      }
    }

    this.logger.log(
      `Clerk sync complete fetched=${summary.totalFetched} created=${summary.created} updated=${summary.updated} deactivated=${summary.deactivated} errors=${summary.errors.length}`
    )
    return summary
  }

  /** Portal users live in a second Clerk instance; they are not stale just because the admin instance lacks them. */
  private async listPortalClerkUserIds(): Promise<string[]> {
    const portal = clerkInstances(this.configService).find(instance => instance.name === "portal")
    if (!portal) return []
    const clerk = createClerkClient({ secretKey: portal.secretKey })
    const limit = 500
    const ids: string[] = []
    for (;;) {
      const page = await withClerkRateLimitRetry(() => clerk.users.getUserList({ limit, offset: ids.length }))
      ids.push(...page.data.map(user => user.id))
      if (page.data.length < limit) return ids
    }
  }
}
