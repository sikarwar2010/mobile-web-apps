import { beforeEach, describe, expect, it, jest } from "@jest/globals"

type ClerkUser = {
  id: string
  primaryEmailAddressId: string
  emailAddresses: unknown[]
  firstName: string
  banned?: boolean
}

const pages = new Map<string, ClerkUser[]>()
const listFailures = new Map<string, unknown>()
jest.unstable_mockModule("@clerk/backend", () => ({
  verifyToken: jest.fn(),
  createClerkClient: ({ secretKey }: { secretKey: string }) => ({
    users: {
      getUserList: () => {
        const failure = listFailures.get(secretKey)
        if (failure instanceof Error) return Promise.reject(failure)
        if (failure) return Promise.reject(new Error("Clerk list failed"))
        const data = pages.get(secretKey) ?? []
        return Promise.resolve({ data, totalCount: data.length })
      },
    },
  }),
}))

const { ClerkUserSyncService } = await import("./clerk-user-sync.service.js")

const clerkUser = (id: string, status = "verified"): ClerkUser => ({
  id,
  firstName: id,
  primaryEmailAddressId: `em_${id}`,
  emailAddresses: [{ id: `em_${id}`, emailAddress: `${id}@example.test`, verification: { status } }],
})

describe("ClerkUserSyncService", () => {
  const upsert = jest.fn<(input: { clerkUserId: string; emailVerified: boolean }) => Promise<{ action: string }>>()
  const deactivateIdentity = jest.fn<(input: { clerkUserId: string }) => Promise<string>>()
  const findMany = jest.fn<(args: { where: { NOT: { OR: unknown[] } } }) => Promise<unknown[]>>()
  const findUnique = jest.fn<(args: { where: { clerkUserId: string } }) => Promise<unknown>>()
  const env: Record<string, string> = {}

  const service = () =>
    new ClerkUserSyncService(
      { get: (key: string) => env[key] } as never,
      { upsert } as never,
      { deactivateIdentity } as never,
      { db: { user: { findMany, findUnique } } } as never
    )

  beforeEach(() => {
    jest.clearAllMocks()
    pages.clear()
    listFailures.clear()
    for (const key of Object.keys(env)) delete env[key]
    env.CLERK_SECRET_KEY = "sk_admin"
    upsert.mockResolvedValue({ action: "updated" })
    deactivateIdentity.mockResolvedValue("deactivated")
    findMany.mockResolvedValue([{ id: "u-gone", clerkUserId: "user_gone", email: "g@example.test", fullName: "Gone" }])
    findUnique.mockResolvedValue(null)
  })

  it("deactivates users that Clerk no longer has and passes on email verification", async () => {
    pages.set("sk_admin", [clerkUser("user_admin"), clerkUser("user_new", "unverified")])
    const summary = await service().syncFromClerk("user_admin")
    expect(summary.deactivated).toBe(1)
    expect(upsert.mock.calls.map(([input]) => [input.clerkUserId, input.emailVerified])).toEqual([
      ["user_admin", true],
      ["user_new", false],
    ])
  })

  it("deactivates nobody when the key returns an empty user list", async () => {
    pages.set("sk_admin", [])
    const summary = await service().syncFromClerk("user_admin")
    expect(summary.deactivated).toBe(0)
    expect(deactivateIdentity).not.toHaveBeenCalled()
    expect(summary.errors.at(-1)?.message).toMatch(/empty/)
  })

  it("deactivates nobody when the key returns another Clerk instance", async () => {
    pages.set("sk_admin", [clerkUser("user_from_other_instance")])
    const summary = await service().syncFromClerk("user_admin")
    expect(summary.deactivated).toBe(0)
    expect(deactivateIdentity).not.toHaveBeenCalled()
    expect(summary.errors.at(-1)?.message).toMatch(/CLERK_SECRET_KEY/)
  })

  it("does not deactivate when Clerk list fails", async () => {
    listFailures.set("sk_admin", Object.assign(new Error("Too Many Requests"), { status: 429 }))
    const summary = await service().syncFromClerk("user_admin")
    expect(summary.deactivated).toBe(0)
    expect(deactivateIdentity).not.toHaveBeenCalled()
    expect(summary.errors.at(-1)?.message).toMatch(/no local deactivations/)
  })

  it("reconcile deactivates absent users when the Clerk list is non-empty", async () => {
    pages.set("sk_admin", [clerkUser("user_admin")])
    const summary = await service().reconcileFromClerk()
    expect(summary.deactivated).toBe(1)
  })

  it("does not deactivate when the admin Clerk list is empty even if portal users exist", async () => {
    env.PORTAL_CLERK_SECRET_KEY = "sk_portal"
    pages.set("sk_admin", [])
    pages.set("sk_portal", [clerkUser("user_citizen")])
    const summary = await service().reconcileFromClerk()
    expect(summary.deactivated).toBe(0)
    expect(deactivateIdentity).not.toHaveBeenCalled()
    expect(summary.errors.at(-1)?.message).toMatch(/empty/)
  })

  it("does not treat portal-instance users as stale", async () => {
    env.PORTAL_CLERK_SECRET_KEY = "sk_portal"
    pages.set("sk_admin", [clerkUser("user_admin")])
    pages.set("sk_portal", [clerkUser("user_citizen")])
    await service().syncFromClerk("user_admin")
    expect(findMany.mock.calls[0]?.[0].where.NOT.OR).toContainEqual({
      clerkUserId: { in: ["user_admin", "user_citizen"] },
    })
  })
})
