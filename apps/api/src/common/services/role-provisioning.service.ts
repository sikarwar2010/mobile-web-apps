import { Injectable, Logger } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import { promoteUserToAdmin } from "@workspace/database"
import { prismaErrorCode } from "../utils/prisma-error.util.js"
import { PrismaService } from "../../prisma/prisma.service.js"

/**
 * Bootstraps ADMIN when clerkUserId is listed in BOOTSTRAP_ADMIN_CLERK_USER_IDS.
 * First sign-in never grants ADMIN. Otherwise the caller assigns PENDING_APPROVAL.
 */
@Injectable()
export class RoleProvisioningService {
  private readonly logger = new Logger(RoleProvisioningService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService
  ) {}

  async ensureBootstrapAdmin(userId: string, clerkUserId: string): Promise<boolean> {
    const bootstrapIds = this.parseBootstrapIds()
    if (!bootstrapIds.has(clerkUserId)) {
      return false
    }

    const result = await promoteUserToAdmin(this.prisma.db, userId)
    if (result.status === "admin-role-not-found") {
      this.logger.error("ADMIN role not found — run db seed / wait for access bootstrap on startup")
      return false
    }

    if (result.status === "promoted") {
      this.logger.log(`Bootstrapped ADMIN for configured clerkUserId=${clerkUserId}`)
    }
    return true
  }

  /**
   * Assigns PENDING_APPROVAL when the user has no active tenant roles
   * (and was not bootstrapped as ADMIN). Concurrent first login reloads the winner.
   */
  async ensurePendingApproval(userId: string): Promise<boolean> {
    const existing = await this.prisma.db.userTenantRole.findFirst({
      where: { userId, isActive: true },
      select: { id: true },
    })
    if (existing) {
      return false
    }

    const pendingRole = await this.prisma.db.role.findUnique({
      where: { name: "PENDING_APPROVAL" },
      select: { id: true },
    })
    if (!pendingRole) {
      this.logger.error("PENDING_APPROVAL role not found — run db seed")
      return false
    }

    try {
      await this.prisma.db.userTenantRole.create({
        data: {
          userId,
          roleId: pendingRole.id,
          assignedBy: userId,
          stateId: null,
          districtId: null,
          ulbId: null,
          wardId: null,
          isActive: true,
        },
      })
    } catch (err) {
      if (prismaErrorCode(err) !== "P2002") {
        throw err
      }
      const winner = await this.prisma.db.userTenantRole.findFirst({
        where: { userId, isActive: true },
        select: { id: true },
      })
      if (winner) {
        return false
      }
      throw err
    }

    const pendingRows = await this.prisma.db.userTenantRole.findMany({
      where: { userId, isActive: true, roleId: pendingRole.id },
      // The id breaks a tie, so parallel first requests always keep the same row.
      orderBy: [{ assignedAt: "asc" }, { id: "asc" }],
      select: { id: true },
    })
    if (pendingRows.length > 1) {
      const extras = pendingRows.slice(1).map(row => row.id)
      await this.prisma.db.userTenantRole.updateMany({
        where: { id: { in: extras } },
        data: { isActive: false, deactivatedAt: new Date(), deactivatedBy: userId },
      })
    }

    this.logger.log(`Assigned PENDING_APPROVAL for userId=${userId}`)
    return true
  }

  private parseBootstrapIds(): Set<string> {
    const raw = this.configService.get<string>("BOOTSTRAP_ADMIN_CLERK_USER_IDS") ?? ""
    const ids = new Set(
      raw
        .split(",")
        .map(id => id.trim())
        .filter(Boolean)
    )
    if (ids.size === 0 && raw.length > 0) {
      this.logger.warn("BOOTSTRAP_ADMIN_CLERK_USER_IDS is set but parsed to empty — check for whitespace-only values")
    }
    return ids
  }
}
