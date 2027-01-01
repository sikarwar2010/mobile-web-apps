import { describe, expect, it, jest } from "@jest/globals"
import { NotFoundException } from "@nestjs/common"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { NotificationsRepository } from "./notifications.repository.js"

const user: AuthenticatedUser = {
  id: "user-1",
  clerkUserId: "clerk",
  email: "a@b.c",
  fullName: "Asha",
  phone: null,
  isActive: true,
  permissions: ["dashboard:view"],
  tenantRoles: [],
}

describe("NotificationsRepository", () => {
  it("counts only unread rows for the authenticated user", async () => {
    const prisma = {
      db: {
        notification: {
          count: jest.fn().mockResolvedValue(3 as never),
        },
      },
    }
    const repo = new NotificationsRepository(prisma as never)
    await expect(repo.countUnread(user)).resolves.toBe(3)
    expect(prisma.db.notification.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ userId: "user-1", readAt: null }),
      take: 100,
    })
  })

  it("lists only the authenticated user's persisted rows", async () => {
    const prisma = {
      db: {
        notification: {
          findMany: jest.fn().mockResolvedValue([] as never),
          count: jest.fn().mockResolvedValue(0 as never),
        },
      },
    }
    const repo = new NotificationsRepository(prisma as never)
    await repo.findForUser(user, { page: 1, limit: 20, read: "unread" })
    expect(prisma.db.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: "user-1", readAt: null }),
      })
    )
  })

  it("marks an unread notification as read for its owner", async () => {
    const existing = { id: "n-1", userId: "user-1", readAt: null }
    const updated = { ...existing, readAt: new Date("2026-12-31T09:00:00.000Z") }
    const prisma = {
      db: {
        notification: {
          findFirst: jest.fn().mockResolvedValue(existing as never),
          update: jest.fn().mockResolvedValue(updated as never),
        },
      },
    }
    const repo = new NotificationsRepository(prisma as never)
    await expect(repo.markRead(user, "n-1")).resolves.toEqual(updated)
    expect(prisma.db.notification.findFirst).toHaveBeenCalledWith({
      where: { id: "n-1", userId: "user-1" },
    })
  })

  it("marks one notification read and denies another user's row", async () => {
    const prisma = {
      db: {
        notification: {
          findFirst: jest.fn().mockResolvedValue(null as never),
          update: jest.fn(),
        },
      },
    }
    const repo = new NotificationsRepository(prisma as never)
    await expect(repo.markRead(user, "n-other")).rejects.toBeInstanceOf(NotFoundException)
    expect(prisma.db.notification.update).not.toHaveBeenCalled()
  })

  it("marks all current unread rows with a watermark and does not delete", async () => {
    const watermark = new Date("2026-12-31T09:00:00.000Z")
    const prisma = {
      db: {
        notification: {
          updateMany: jest.fn().mockResolvedValue({ count: 4 } as never),
          deleteMany: jest.fn(),
        },
      },
    }
    const repo = new NotificationsRepository(prisma as never)
    await expect(repo.markAllRead(user, watermark)).resolves.toEqual({ updated: 4, watermark })
    expect(prisma.db.notification.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", readAt: null, createdAt: { lte: watermark } },
      data: { readAt: watermark },
    })
    expect(prisma.db.notification.deleteMany).not.toHaveBeenCalled()
  })
})
