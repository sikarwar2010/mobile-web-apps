import { beforeEach, describe, expect, it, jest } from "@jest/globals"
import { UnauthorizedException } from "@nestjs/common"
import type { ConfigService } from "@nestjs/config"
import type { Reflector } from "@nestjs/core"
import type { ClerkIdentityService, LocalUserRecord } from "../../users/clerk-identity.service.js"

const verifySessionToken = jest.fn<(...args: unknown[]) => Promise<{ sub?: string }>>()
const getUser = jest.fn<(clerkUserId: string) => Promise<Record<string, unknown>>>()

jest.unstable_mockModule("./clerk-instance.js", () => ({
  classifyTokenVerificationError: (err: unknown) => {
    const message = err instanceof Error ? err.message : String(err)
    return /expired/i.test(message) ? "expired" : "invalid"
  },
  clerkClientFor: () => ({ users: { getUser } }),
  clerkInstances: () => [{ name: "admin", secretKey: "sk_test_admin", authorizedParties: [] }],
  formatSessionTokenDiagnostics: () => "iss=absent azp=absent sub=absent sid=absent",
  sessionTokenDiagnostics: () => ({ iss: null, azp: null, sub: null, sid: null }),
  unauthorizedMessageForVerifyKind: (kind: string) =>
    kind === "expired" ? "Session token expired. Sign in again." : "Invalid session token.",
  verifySessionToken,
}))

jest.unstable_mockModule("../../users/clerk-api-retry.js", () => ({
  withClerkRateLimitRetry: async (operation: () => Promise<unknown>) => operation(),
}))

const { ClerkAuthGuard } = await import("./clerk-auth.guard.js")

function contextFor(authorization?: string) {
  const request: { headers: { authorization?: string }; user?: unknown } = {
    headers: authorization ? { authorization } : {},
  }
  return {
    request,
    context: {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => request }),
    },
  }
}

describe("ClerkAuthGuard.canActivate", () => {
  const findByClerkUserId = jest.fn<(clerkUserId: string) => Promise<LocalUserRecord | null>>()
  const resolveLocalUser = jest.fn<(...args: unknown[]) => Promise<unknown>>()
  const deactivateConfirmedClerkAbsence = jest.fn<(...args: unknown[]) => Promise<void>>()

  const identity = {
    findByClerkUserId,
    resolveLocalUser,
    deactivateConfirmedClerkAbsence,
  } as unknown as ClerkIdentityService

  const guard = new ClerkAuthGuard(
    { getAllAndOverride: () => false } as unknown as Reflector,
    {
      get: (key: string) => {
        if (key === "NODE_ENV") return "production"
        if (key === "CLERK_SECRET_KEY") return "sk_test_admin"
        return undefined
      },
    } as unknown as ConfigService,
    identity
  )

  const activeUser: LocalUserRecord = {
    id: "uuid-a",
    clerkUserId: "user_a",
    email: "a@example.com",
    fullName: "Surveyor A",
    phone: null,
    isActive: true,
    lastLoginAt: new Date(),
  }

  beforeEach(() => {
    jest.clearAllMocks()
    verifySessionToken.mockResolvedValue({ sub: "user_a" })
    findByClerkUserId.mockResolvedValue(activeUser)
    resolveLocalUser.mockResolvedValue({ id: "uuid-a", clerkUserId: "user_a", permissions: ["survey:view"] })
    getUser.mockResolvedValue({
      id: "user_a",
      banned: false,
      firstName: "Surveyor",
      lastName: "A",
      username: null,
      primaryEmailAddressId: "em_1",
      emailAddresses: [{ id: "em_1", emailAddress: "a@example.com", verification: { status: "verified" } }],
      primaryPhoneNumber: null,
    })
  })

  it("rejects a missing Bearer token", async () => {
    const { context } = contextFor()
    await expect(guard.canActivate(context as never)).rejects.toBeInstanceOf(UnauthorizedException)
    expect(resolveLocalUser).not.toHaveBeenCalled()
  })

  it("rejects an expired session token", async () => {
    verifySessionToken.mockRejectedValue(new Error("JWT expired"))
    const { context } = contextFor("Bearer expired.token")
    await expect(guard.canActivate(context as never)).rejects.toThrow(/expired/i)
    expect(findByClerkUserId).not.toHaveBeenCalled()
  })

  it("rejects an invalid session token", async () => {
    verifySessionToken.mockRejectedValue(new Error("signature mismatch"))
    const { context } = contextFor("Bearer invalid.token")
    await expect(guard.canActivate(context as never)).rejects.toThrow(/invalid session token/i)
    expect(findByClerkUserId).not.toHaveBeenCalled()
  })

  it("provisions on first login after verifying the Clerk subject", async () => {
    findByClerkUserId.mockResolvedValue(null)
    getUser.mockResolvedValue({
      id: "user_new",
      banned: false,
      firstName: "Bob",
      lastName: null,
      username: null,
      primaryEmailAddressId: "em_1",
      emailAddresses: [{ id: "em_1", emailAddress: "b@example.com", verification: { status: "verified" } }],
      primaryPhoneNumber: null,
    })
    verifySessionToken.mockResolvedValue({ sub: "user_new" })
    resolveLocalUser.mockResolvedValue({ id: "u2", clerkUserId: "user_new", permissions: [] })
    const { context, request } = contextFor("Bearer valid.token")

    await expect(guard.canActivate(context as never)).resolves.toBe(true)
    expect(resolveLocalUser).toHaveBeenCalledWith(
      expect.objectContaining({
        clerkUserId: "user_new",
        email: "b@example.com",
        profileFetched: true,
      })
    )
    expect(request.user).toEqual(expect.objectContaining({ clerkUserId: "user_new" }))
  })

  it("loads an existing local user for a valid session", async () => {
    const { context, request } = contextFor("Bearer valid.token")
    await expect(guard.canActivate(context as never)).resolves.toBe(true)
    expect(resolveLocalUser).toHaveBeenCalledWith(expect.objectContaining({ clerkUserId: "user_a" }))
    expect(request.user).toEqual(expect.objectContaining({ id: "uuid-a" }))
  })

  it("rejects a locally disabled user before Clerk profile refresh", async () => {
    findByClerkUserId.mockResolvedValue({ ...activeUser, isActive: false })
    const { context } = contextFor("Bearer valid.token")
    await expect(guard.canActivate(context as never)).rejects.toThrow(/disabled/i)
    expect(getUser).not.toHaveBeenCalled()
    expect(resolveLocalUser).not.toHaveBeenCalled()
  })

  it("deactivates a banned Clerk user and rejects the request", async () => {
    findByClerkUserId.mockResolvedValue({ ...activeUser, lastLoginAt: new Date(0) })
    getUser.mockResolvedValue({
      id: "user_a",
      banned: true,
      firstName: "Surveyor",
      lastName: "A",
      username: null,
      primaryEmailAddressId: "em_1",
      emailAddresses: [{ id: "em_1", emailAddress: "a@example.com", verification: { status: "verified" } }],
      primaryPhoneNumber: null,
    })
    const { context } = contextFor("Bearer valid.token")
    await expect(guard.canActivate(context as never)).rejects.toThrow(/disabled/i)
    expect(deactivateConfirmedClerkAbsence).toHaveBeenCalled()
    expect(resolveLocalUser).not.toHaveBeenCalled()
  })

  it("deactivates when Clerk confirms the user is gone", async () => {
    findByClerkUserId.mockResolvedValue({ ...activeUser, lastLoginAt: new Date(0) })
    getUser.mockRejectedValue(Object.assign(new Error("not found"), { status: 404 }))
    const { context } = contextFor("Bearer valid.token")
    await expect(guard.canActivate(context as never)).rejects.toThrow(/disabled/i)
    expect(deactivateConfirmedClerkAbsence).toHaveBeenCalled()
  })

  it("keeps an existing active user when Clerk is rate limited", async () => {
    findByClerkUserId.mockResolvedValue({ ...activeUser, lastLoginAt: new Date(0) })
    getUser.mockRejectedValue(Object.assign(new Error("Too Many Requests"), { status: 429 }))
    const { context } = contextFor("Bearer valid.token")
    await expect(guard.canActivate(context as never)).resolves.toBe(true)
    expect(deactivateConfirmedClerkAbsence).not.toHaveBeenCalled()
    expect(resolveLocalUser).toHaveBeenCalledWith(
      expect.objectContaining({ clerkUserId: "user_a", profileFetched: false })
    )
  })

  it("keeps an existing active user when Clerk returns a server error", async () => {
    findByClerkUserId.mockResolvedValue({ ...activeUser, lastLoginAt: new Date(0) })
    getUser.mockRejectedValue(Object.assign(new Error("upstream unavailable"), { status: 503 }))
    const { context } = contextFor("Bearer valid.token")
    await expect(guard.canActivate(context as never)).resolves.toBe(true)
    expect(deactivateConfirmedClerkAbsence).not.toHaveBeenCalled()
    expect(resolveLocalUser).toHaveBeenCalledWith(
      expect.objectContaining({ clerkUserId: "user_a", profileFetched: false })
    )
  })

  it("asks Clerk once when one screen sends several requests with a stale profile", async () => {
    findByClerkUserId.mockResolvedValue({ ...activeUser, lastLoginAt: new Date(0) })
    const send = () => guard.canActivate(contextFor("Bearer valid.token").context as never)
    await expect(Promise.all(Array.from({ length: 8 }, send))).resolves.toEqual(Array(8).fill(true))
    expect(getUser).toHaveBeenCalledTimes(1)
    // Nothing is kept afterwards, so a later ban or deletion is still seen.
    await send()
    expect(getUser).toHaveBeenCalledTimes(2)
  })

  it("does not remember a failed Clerk call", async () => {
    findByClerkUserId.mockResolvedValue({ ...activeUser, lastLoginAt: new Date(0) })
    getUser.mockRejectedValueOnce(Object.assign(new Error("upstream unavailable"), { status: 503 }))
    await guard.canActivate(contextFor("Bearer valid.token").context as never)
    await guard.canActivate(contextFor("Bearer valid.token").context as never)
    expect(resolveLocalUser).toHaveBeenLastCalledWith(expect.objectContaining({ profileFetched: true }))
  })
})
