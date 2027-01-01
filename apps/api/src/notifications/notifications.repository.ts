import { Injectable, NotFoundException } from "@nestjs/common"
import type { Prisma } from "@workspace/database"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { buildTenantWhere, resolveTenantScope } from "../common/utils/tenant-scope.util.js"
import { getSkipTake, toPaginatedResult } from "../common/utils/pagination.util.js"
import { PrismaService } from "../prisma/prisma.service.js"
import type { NotificationQueryDto } from "./dto/notification-query.dto.js"

@Injectable()
export class NotificationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findForUser(user: AuthenticatedUser, query: NotificationQueryDto) {
    const { skip, take, page, limit } = getSkipTake(query)
    const where = this.scopedWhere(user, query.read ?? "all")

    const [items, total] = await Promise.all([
      this.prisma.db.notification.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          survey: {
            select: {
              id: true,
              propertyId: true,
              surveyStatus: true,
              createdById: true,
            },
          },
        },
      }),
      this.prisma.db.notification.count({ where }),
    ])

    const notifications = items.map(item => ({
      id: item.id,
      type: item.type,
      message: item.message,
      surveyId: item.surveyId,
      propertyId: item.survey?.propertyId ?? "",
      surveyStatus: item.survey?.surveyStatus ?? null,
      createdAt: item.createdAt,
      changedAt: item.createdAt,
      readAt: item.readAt,
      isRead: item.readAt !== null,
      isOwnSurvey: item.survey?.createdById === user.id,
    }))

    return toPaginatedResult(notifications, total, page, limit)
  }

  /** Every open app asks for this twice a minute. Badges show at most "99+", so counting stops at 100. */
  countUnread(user: AuthenticatedUser) {
    return this.prisma.db.notification.count({
      where: this.scopedWhere(user, "unread"),
      take: 100,
    })
  }

  async markRead(user: AuthenticatedUser, id: string) {
    const existing = await this.prisma.db.notification.findFirst({
      where: { id, userId: user.id },
    })
    if (!existing) throw new NotFoundException("Notification not found")
    if (existing.readAt) return existing
    return this.prisma.db.notification.update({
      where: { id: existing.id },
      data: { readAt: new Date() },
    })
  }

  async markAllRead(user: AuthenticatedUser, watermark: Date) {
    const result = await this.prisma.db.notification.updateMany({
      where: {
        userId: user.id,
        readAt: null,
        createdAt: { lte: watermark },
      },
      data: { readAt: watermark },
    })
    return { updated: result.count, watermark }
  }

  private scopedWhere(user: AuthenticatedUser, read: "all" | "unread" | "read"): Prisma.NotificationWhereInput {
    const scope = resolveTenantScope(user.tenantRoles)
    const tenantWhere = buildTenantWhere(scope)
    const where: Prisma.NotificationWhereInput = {
      userId: user.id,
      OR: [{ surveyId: null }, { survey: { deletedAt: null, ...(tenantWhere ?? {}) } }],
    }
    if (read === "unread") where.readAt = null
    if (read === "read") where.readAt = { not: null }
    return where
  }
}
