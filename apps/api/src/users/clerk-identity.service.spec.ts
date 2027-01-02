import { beforeEach, describe, expect, it, jest } from "@jest/globals"
import { UnauthorizedException } from "@nestjs/common"
import type { RoleProvisioningService } from "../common/services/role-provisioning.service.js"
import type { TenantScopeService } from "../common/services/tenant-scope.service.js"
import type { PrismaService } from "../prisma/prisma.service.js"
import { classifyClerkBackendError, ClerkIdentityService } from "./clerk-identity.service.js"
import type { UsersRepository } from "./users.repository.js"

describe("classifyClerkBackendError", () => {
  it("treats HTTP 404 as confirmed absence", () => {
    expect(classifyClerkBackendError({ status: 404 })).toBe("not_found")
  })

  it("treats HTTP 429 as rate limiting, not deletion", () => {
    expect(classifyClerkBackendError({ status: 429 })).toBe("rate_limited")
  })

  it("treats other failures as transient", () => {
    expect(classifyClerkBackendError(new Error("socket hang up"))).toBe("transient")
    expect(classifyClerkBackendError({ status: 503 })).toBe("transient")
  })
})

describe("ClerkIdentityService.resolveLocalUser", () => {
  const findUnique = jest.fn<(...args: unknown[]) => Promise<unknown>>()
  const userCreate = jest.fn<(...args: unknown[]) => Promise<unknown>>()
  const userUpdate = jest.fn<(...args: unknown[]) => Promise<unknown>>()
  const auditCreate = jest.fn<(...args: unknown[]) => Promise<unknown>>()
  const transaction = jest.fn<(...args: unknown[]) => Promise<unknown>>()
  const ensureBootstrapAdmin = jest.fn<(...args: unknown[]) => Promise<boolean>>()
  const ensurePendingApproval = jest.fn<(...args: unknown[]) => Promise<unknown>>()
  const loadUserContext = jest.fn<(...args: unknown[]) => Promise<unknown>>()
  const deactivateIdentity = jest.fn<(...args: unknown[]) => Promise<unknown>>()

  let service: ClerkIdentityService

  beforeEach(() => {
    jest.clearAllMocks()
    transaction.mockImplementation(async (operation: unknown) => {
      const run = operation as (tx: {
        user: { create: typeof userCreate }
        securityAudit: { create: typeof auditCreate }
      }) => Promise<unknown>
      return run({
        user: { create: userCreate },
        securityAudit: { create: auditCreate },
      })
    })
    const prisma = {
      db: {
        user: { findUnique, create: userCreate, update: userUpdate },
        securityAudit: { create: auditCreate },
        $transaction: transaction,
      },
    } as unknown as PrismaService
    service = new ClerkIdentityService(
      prisma,
      { loadUserContext } as unknown as TenantScopeService,
      { ensureBootstrapAdmin, ensurePendingApproval } as unknown as RoleProvisioningService,
      { deactivateIdentity } as unknown as UsersRepository
    )
    ensureBootstrapAdmin.mockResolvedValue(false)
    ensurePendingApproval.mockResolvedValue(true)
    loadUserContext.mockResolvedValue({ permissions: ["survey:view"], tenantRoles: [] })
    auditCreate.mockResolvedValue({ id: "audit-1" })
  })

  it("refuses JIT create when Clerk email is missing", async () => {
    findUnique.mockResolvedValue(null)

    await expect(
      service.resolveLocalUser({
        clerkUserId: "user_new",
        email: "",
        fullName: "User",
        phone: null,
        profileFetched: true,
      })
    ).rejects.toThrow(UnauthorizedException)

    expect(userCreate).not.toHaveBeenCalled()
  })

  it("refuses JIT create when Clerk profile was not fetched", async () => {
    findUnique.mockResolvedValue(null)

    await expect(
      service.resolveLocalUser({
        clerkUserId: "user_new",
        email: "",
        fullName: "User",
        phone: null,
        profileFetched: false,
      })
    ).rejects.toThrow(UnauthorizedException)

    expect(userCreate).not.toHaveBeenCalled()
  })

  it("does not resurrect an inactive user matched by email", async () => {
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: "u1",
      email: "a@example.com",
      clerkUserId: "user_old",
      isActive: false,
      fullName: "Ada",
      phone: null,
    })

    await expect(
      service.resolveLocalUser({
        clerkUserId: "user_new",
        email: "a@example.com",
        fullName: "Ada",
        phone: null,
        profileFetched: true,
      })
    ).rejects.toThrow(/disabled/i)

    expect(userCreate).not.toHaveBeenCalled()
  })

  it("loads application user A by clerkUserId for Clerk user A", async () => {
    findUnique.mockResolvedValueOnce({
      id: "uuid-a",
      clerkUserId: "user_a",
      email: "a@example.com",
      fullName: "Surveyor A",
      phone: null,
      isActive: true,
    })
    userUpdate.mockResolvedValue({
      id: "uuid-a",
      clerkUserId: "user_a",
      email: "a@example.com",
      fullName: "Surveyor A",
      phone: null,
      isActive: true,
    })

    const result = await service.resolveLocalUser({
      clerkUserId: "user_a",
      email: "a@example.com",
      fullName: "Surveyor A",
      phone: null,
      profileFetched: true,
    })

    expect(result).toEqual(expect.objectContaining({ id: "uuid-a", clerkUserId: "user_a" }))
    expect(result.id).not.toBe("user_a")
    expect(userCreate).not.toHaveBeenCalled()
  })

  it("refuses verified-email rebind of a live Clerk identity", async () => {
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: "uuid-a",
      email: "shared@example.com",
      clerkUserId: "user_a",
      isActive: true,
      fullName: "Surveyor A",
      phone: null,
    })

    await expect(
      service.resolveLocalUser({
        clerkUserId: "user_b",
        email: "shared@example.com",
        fullName: "Surveyor A",
        phone: null,
        profileFetched: true,
        emailVerified: true,
      })
    ).rejects.toThrow(/already linked to a different Clerk account/i)

    expect(userCreate).not.toHaveBeenCalled()
    expect(userUpdate).not.toHaveBeenCalled()
  })

  it("refuses unverified email adoption for a different real clerkUserId", async () => {
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: "uuid-a",
      email: "google@example.com",
      clerkUserId: "user_password",
      isActive: true,
      fullName: "Surveyor A",
      phone: null,
    })

    await expect(
      service.resolveLocalUser({
        clerkUserId: "user_google",
        email: "google@example.com",
        fullName: "Surveyor A",
        phone: null,
        profileFetched: true,
        emailVerified: false,
      })
    ).rejects.toThrow(/already linked to a different Clerk account/i)
  })

  it("claims a pending: placeholder when the email is verified", async () => {
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: "uuid-pending",
      email: "pending@example.com",
      clerkUserId: "pending:pending@example.com",
      isActive: true,
      fullName: "Pending Surveyor",
      phone: null,
    })
    userUpdate
      .mockResolvedValueOnce({
        id: "uuid-pending",
        email: "pending@example.com",
        clerkUserId: "user_new",
        isActive: true,
        fullName: "Pending Surveyor",
        phone: null,
      })
      .mockResolvedValueOnce({
        id: "uuid-pending",
        email: "pending@example.com",
        clerkUserId: "user_new",
        isActive: true,
        fullName: "Pending Surveyor",
        phone: null,
      })

    const result = await service.resolveLocalUser({
      clerkUserId: "user_new",
      email: "pending@example.com",
      fullName: "Pending Surveyor",
      phone: null,
      profileFetched: true,
      emailVerified: true,
    })

    expect(result).toEqual(expect.objectContaining({ id: "uuid-pending", clerkUserId: "user_new" }))
    expect(userCreate).not.toHaveBeenCalled()
  })

  it("does not hand a pending account to an unverified email", async () => {
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: "uuid-pending",
      email: "admin-to-be@example.com",
      clerkUserId: "pending:admin-to-be@example.com",
      isActive: true,
      fullName: "Admin",
      phone: null,
    })

    await expect(
      service.resolveLocalUser({
        clerkUserId: "user_attacker",
        email: "admin-to-be@example.com",
        fullName: "Mallory",
        phone: null,
        profileFetched: true,
        emailVerified: false,
      })
    ).rejects.toThrow(/verify your email/i)
    expect(userUpdate).not.toHaveBeenCalled()
    expect(userCreate).not.toHaveBeenCalled()
  })

  it("creates a new user and one USER_PROVISIONED audit on first login", async () => {
    findUnique.mockResolvedValue(null)
    userCreate.mockResolvedValue({
      id: "u2",
      clerkUserId: "user_new",
      email: "b@example.com",
      fullName: "Bob",
      phone: null,
      isActive: true,
    })

    const result = await service.resolveLocalUser({
      clerkUserId: "user_new",
      email: "b@example.com",
      fullName: "Bob",
      phone: null,
      profileFetched: true,
    })

    expect(userCreate).toHaveBeenCalled()
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "USER_PROVISIONED", actorId: "u2", targetId: "u2" }),
      })
    )
    expect(ensurePendingApproval).toHaveBeenCalledWith("u2")
    expect(result).toEqual(
      expect.objectContaining({
        id: "u2",
        clerkUserId: "user_new",
        email: "b@example.com",
        permissions: ["survey:view"],
      })
    )
  })

  it("reloads the winner after a concurrent unique-constraint conflict", async () => {
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: "u-winner",
      clerkUserId: "user_new",
      email: "b@example.com",
      fullName: "Bob",
      phone: null,
      isActive: true,
    })
    userCreate.mockRejectedValue({ code: "P2002" })

    const result = await service.resolveLocalUser({
      clerkUserId: "user_new",
      email: "b@example.com",
      fullName: "Bob",
      phone: null,
      profileFetched: true,
    })

    expect(result.id).toBe("u-winner")
    expect(auditCreate).not.toHaveBeenCalled()
  })

  it("does not write lastLoginAt when the Clerk profile is still fresh", async () => {
    const existing = {
      id: "uuid-a",
      clerkUserId: "user_a",
      email: "a@example.com",
      fullName: "Surveyor A",
      phone: null,
      isActive: true,
    }
    const result = await service.resolveLocalUser({
      clerkUserId: "user_a",
      email: "",
      fullName: "User",
      phone: null,
      profileFetched: false,
      touchLogin: false,
      existing,
    })
    expect(userUpdate).not.toHaveBeenCalled()
    expect(loadUserContext).toHaveBeenCalledWith("uuid-a")
    expect(result).toEqual(expect.objectContaining({ id: "uuid-a", permissions: ["survey:view"] }))
  })

  it("keeps the user signed in under the old email when the new one belongs to another account", async () => {
    const existing = {
      id: "uuid-a",
      clerkUserId: "user_a",
      email: "a@example.com",
      fullName: "Surveyor A",
      phone: null,
      isActive: true,
    }
    userUpdate.mockRejectedValueOnce({ code: "P2002" }).mockResolvedValueOnce(existing)
    const result = await service.resolveLocalUser({
      clerkUserId: "user_a",
      email: "taken@example.com",
      fullName: "Surveyor A",
      phone: null,
      profileFetched: true,
      existing,
    })
    expect(result).toEqual(expect.objectContaining({ id: "uuid-a", email: "a@example.com" }))
    const retry = userUpdate.mock.calls[1]?.[0] as { data: Record<string, unknown> }
    expect(retry.data.email).toBeUndefined()
    expect(retry.data).toHaveProperty("lastLoginAt")
  })
})
