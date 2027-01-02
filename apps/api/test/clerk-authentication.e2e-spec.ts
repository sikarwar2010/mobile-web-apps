import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals"
import { type INestApplication } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { createPublicKey, createSign, generateKeyPairSync, randomUUID } from "node:crypto"
import type { Server } from "node:http"
import request from "supertest"
import type { PrismaService as PrismaServiceType } from "../src/prisma/prisma.service.js"

/**
 * Sign-in from the API's point of view, without webhooks and without the dev-auth shortcut. Tokens are really signed
 * and really verified; only Clerk's own HTTP endpoints are answered here. Needs a disposable Postgres and Redis.
 */
const WEB_ORIGIN = "https://web.example.test"
process.env.NODE_ENV = "test"
process.env.ALLOW_DEV_AUTH = "false"
process.env.CLERK_SECRET_KEY = "sk_test_e2e"
process.env.CLERK_AUTHORIZED_PARTIES = WEB_ORIGIN
process.env.BOOTSTRAP_ADMIN_CLERK_USER_IDS = ""
delete process.env.PORTAL_CLERK_SECRET_KEY

type ClerkStub = { status: number; email: string; banned: boolean; google: boolean }
type Profile = { id: string; clerkUserId: string; email: string; permissions: string[]; tenantRoles: unknown[] }
type Body<T = unknown> = { message: string; data: T }

const KID = `ins_${randomUUID()}`
const signer = generateKeyPairSync("rsa", { modulusLength: 2048 })
const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 })
const jwk = {
  ...createPublicKey(signer.privateKey).export({ format: "jwk" }),
  kid: KID,
  alg: "RS256",
  use: "sig",
}

const clerkUsers = new Map<string, ClerkStub>()
const clerkCalls: string[] = []

/** The fields that the Clerk SDK and the guard read from a user. */
function clerkUser(id: string, stub: ClerkStub) {
  const verification = { status: "verified", strategy: stub.google ? "from_oauth_google" : "email_code" }
  return {
    object: "user",
    id,
    banned: stub.banned,
    first_name: "Test",
    last_name: "Person",
    username: null,
    primary_email_address_id: `idn_${id}`,
    email_addresses: [{ id: `idn_${id}`, email_address: stub.email, verification, linked_to: [] }],
    phone_numbers: [],
    web3_wallets: [],
    external_accounts: [],
  }
}

const realFetch = globalThis.fetch
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.hostname !== "api.clerk.com") return realFetch(input, init)
  clerkCalls.push(url.pathname)
  if (url.pathname === "/v1/jwks") return Promise.resolve(Response.json({ keys: [jwk] }))
  const id = url.pathname.split("/").pop() ?? ""
  const stub = clerkUsers.get(id)
  if (!stub || stub.status !== 200) {
    const errors = [{ code: "stub", message: "stub", long_message: "stub" }]
    return Promise.resolve(Response.json({ errors }, { status: stub?.status ?? 404 }))
  }
  return Promise.resolve(Response.json(clerkUser(id, stub)))
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")

function token(sub: string, claims: Record<string, unknown> = {}, key = signer.privateKey): string {
  const now = Math.floor(Date.now() / 1000)
  const body = [
    encode({ alg: "RS256", kid: KID, typ: "JWT" }),
    encode({
      sub,
      sid: `sess_${randomUUID()}`,
      iss: "https://clerk.example.test",
      iat: now,
      nbf: now - 5,
      exp: now + 60,
      ...claims,
    }),
  ].join(".")
  return `${body}.${createSign("RSA-SHA256").update(body).sign(key, "base64url")}`
}

/** Browser tokens name their origin. The phone has none, so its tokens do not. */
const webToken = (sub: string) => token(sub, { azp: WEB_ORIGIN })
const mobileToken = (sub: string) => token(sub)

describe("Clerk authentication (e2e)", () => {
  let app: INestApplication
  let db: PrismaServiceType["db"]

  const me = (bearer: string) =>
    request(app.getHttpServer() as Server)
      .get("/users/me")
      .set("authorization", `Bearer ${bearer}`)
  const profile = (response: { body: unknown }) => (response.body as Body<Profile>).data
  const profileCalls = (sub: string) => clerkCalls.filter(path => path === `/v1/users/${sub}`).length

  /** A person who exists in Clerk but has never used this application. */
  function person(overrides: Partial<ClerkStub> = {}) {
    const sub = `user_${randomUUID().replaceAll("-", "")}`
    const stub = { status: 200, email: `${sub}@example.test`.toLowerCase(), banned: false, google: true, ...overrides }
    clerkUsers.set(sub, stub)
    return { sub, stub }
  }

  const assignRole = async (userId: string, name: string) => {
    const role = await db.role.findUniqueOrThrow({ where: { name } })
    await db.userTenantRole.updateMany({ where: { userId }, data: { isActive: false } })
    await db.userTenantRole.create({ data: { userId, roleId: role.id, assignedBy: userId } })
  }

  beforeAll(async () => {
    const [{ AppModule }, { PrismaService }] = await Promise.all([
      import("../src/app.module.js"),
      import("../src/prisma/prisma.service.js"),
    ])
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile()
    app = moduleRef.createNestApplication()
    await app.listen(0, "127.0.0.1")
    db = app.get(PrismaService).db
  }, 60_000)

  afterAll(async () => {
    globalThis.fetch = realFetch
    await app?.close()
  })

  beforeEach(() => {
    clerkCalls.length = 0
  })

  describe("new Google account", () => {
    it.each([
      ["web", webToken],
      ["mobile", mobileToken],
    ])("gets one pending account without permissions on %s", async (_client, tokenFor) => {
      const { sub, stub } = person()
      const first = profile(await me(tokenFor(sub)).expect(200))
      expect(first).toMatchObject({ clerkUserId: sub, email: stub.email })

      const roles = await db.userTenantRole.findMany({
        where: { userId: first.id, isActive: true },
        include: { role: true },
      })
      expect(roles.map(row => row.role.name)).toEqual(["PENDING_APPROVAL"])
      for (const path of ["/surveys", "/users", "/dashboard/summary", "/qc/metrics"]) {
        await request(app.getHttpServer() as Server)
          .get(path)
          .set("authorization", `Bearer ${tokenFor(sub)}`)
          .expect(403)
      }
    })

    it("is the same application user on web and mobile", async () => {
      const { sub } = person()
      const web = profile(await me(webToken(sub)).expect(200))
      const mobile = profile(await me(mobileToken(sub)).expect(200))
      expect(mobile.id).toBe(web.id)
    })

    it("is created once when web and mobile sign in at the same moment", async () => {
      const { sub, stub } = person()
      const answers = await Promise.all(
        Array.from({ length: 40 }, (_, index) => me(index % 2 ? webToken(sub) : mobileToken(sub)))
      )
      expect(answers.map(answer => answer.status)).toEqual(Array(40).fill(200))
      expect(new Set(answers.map(answer => profile(answer).id)).size).toBe(1)
      const users = await db.user.findMany({ where: { OR: [{ clerkUserId: sub }, { email: stub.email }] } })
      expect(users).toHaveLength(1)
      const userId = users[0]!.id
      expect(await db.userTenantRole.count({ where: { userId, isActive: true } })).toBe(1)
      expect(await db.securityAudit.count({ where: { targetId: userId, action: "USER_PROVISIONED" } })).toBe(1)
    }, 30_000)

    it("keeps many people who sign in together apart", async () => {
      const people = Array.from({ length: 50 }, () => person())
      const answers = await Promise.all(people.flatMap(({ sub }) => [me(webToken(sub)), me(mobileToken(sub))]))
      expect(answers.every(answer => answer.status === 200)).toBe(true)
      expect(answers.map(answer => profile(answer).clerkUserId)).toEqual(people.flatMap(({ sub }) => [sub, sub]))
      expect(await db.user.count({ where: { clerkUserId: { in: people.map(({ sub }) => sub) } } })).toBe(50)
    }, 60_000)

    it("does not take roles or an email from the client", async () => {
      const { sub, stub } = person()
      const forged = token(sub, { role: "ADMIN", email: "admin@example.test", metadata: { role: "ADMIN" } })
      const answer = profile(await me(forged).set("x-dev-clerk-user-id", "user_admin").expect(200))
      expect(answer).toMatchObject({ clerkUserId: sub, email: stub.email })
      await request(app.getHttpServer() as Server)
        .get("/users")
        .set("authorization", `Bearer ${forged}`)
        .expect(403)
    })
  })

  describe("existing account", () => {
    it("keeps its id and role when the person adds Google to an email and password account", async () => {
      const { sub, stub } = person({ google: false })
      const before = profile(await me(webToken(sub)).expect(200))
      await assignRole(before.id, "SURVEYOR")
      // Clerk links a verified Google address to the same Clerk user, so only the way of signing in changes.
      stub.google = true
      const after = profile(await me(mobileToken(sub)).expect(200))
      expect(after.id).toBe(before.id)
      expect(after.permissions.length).toBeGreaterThan(0)
    })

    it("lets a verified Google address claim the account an administrator prepared", async () => {
      const { sub, stub } = person()
      const prepared = await db.user.create({
        data: { clerkUserId: `pending:${randomUUID()}`, email: stub.email, fullName: "Prepared" },
      })
      await assignRole(prepared.id, "SURVEYOR")
      const claimed = profile(await me(mobileToken(sub)).expect(200))
      expect(claimed.id).toBe(prepared.id)
      expect(claimed.permissions.length).toBeGreaterThan(0)
    })

    it("refuses a second Clerk user with the same email instead of merging or duplicating", async () => {
      const owner = person()
      await me(webToken(owner.sub)).expect(200)
      const other = person({ email: owner.stub.email })
      const refused = await me(webToken(other.sub)).expect(401)
      expect((refused.body as Body).message).toMatch(/already linked/i)
      expect(await db.user.count({ where: { email: owner.stub.email } })).toBe(1)
    })

    it("stays usable when its new Clerk email already belongs to somebody else", async () => {
      const owner = person()
      await me(webToken(owner.sub)).expect(200)
      const mover = person()
      const before = profile(await me(webToken(mover.sub)).expect(200))
      mover.stub.email = owner.stub.email
      await db.user.update({ where: { id: before.id }, data: { lastLoginAt: new Date(0) } })
      const after = profile(await me(webToken(mover.sub)).expect(200))
      expect(after).toMatchObject({ id: before.id, email: before.email })
    })

    it("calls Clerk once for a burst of requests, and not at all while the profile is fresh", async () => {
      const { sub } = person()
      const { id } = profile(await me(webToken(sub)).expect(200))
      clerkCalls.length = 0
      await Promise.all(Array.from({ length: 10 }, () => me(webToken(sub)).expect(200)))
      expect(profileCalls(sub)).toBe(0)
      await db.user.update({ where: { id }, data: { lastLoginAt: new Date(0) } })
      await Promise.all(Array.from({ length: 10 }, () => me(webToken(sub)).expect(200)))
      expect(profileCalls(sub)).toBeLessThanOrEqual(2)
    })
  })

  describe("refused sessions", () => {
    it.each([
      ["no token", () => "", /missing bearer/i],
      ["a malformed token", () => "not.a.token", /invalid session token/i],
      ["an expired token", (sub: string) => token(sub, { exp: Math.floor(Date.now() / 1000) - 3600 }), /expired/i],
      ["a token signed by someone else", (sub: string) => token(sub, {}, stranger.privateKey), /invalid session/i],
      ["a token from another website", (sub: string) => token(sub, { azp: "https://evil.test" }), /authorized party/i],
      ["the development shortcut", (sub: string) => `dev:${sub}`, /invalid session token/i],
    ])("answers 401 to %s and creates nobody", async (_case, tokenFor, message) => {
      const { sub } = person()
      const bearer = tokenFor(sub)
      const response = bearer ? await me(bearer) : await request(app.getHttpServer() as Server).get("/users/me")
      expect(response.status).toBe(401)
      expect((response.body as Body).message).toMatch(message)
      expect(await db.user.count({ where: { clerkUserId: sub } })).toBe(0)
    })

    it("locks out an account as soon as it is suspended here", async () => {
      const { sub } = person()
      const { id } = profile(await me(mobileToken(sub)).expect(200))
      await db.user.update({ where: { id }, data: { isActive: false } })
      const response = await me(mobileToken(sub)).expect(401)
      expect((response.body as Body).message).toMatch(/disabled/i)
    })

    it.each([
      ["banned", { banned: true }],
      ["deleted", { status: 404 }],
    ])("locks out an account that Clerk reports as %s, without a webhook", async (_case, change) => {
      const { sub, stub } = person()
      const { id } = profile(await me(webToken(sub)).expect(200))
      Object.assign(stub, change)
      await db.user.update({ where: { id }, data: { lastLoginAt: new Date(0) } })
      await me(webToken(sub)).expect(401)
      expect(await db.user.findUniqueOrThrow({ where: { id } })).toMatchObject({ isActive: false })
    })
  })

  describe("Clerk outage", () => {
    it("keeps known people working and creates nobody from an unverified profile", async () => {
      const known = person()
      const { id } = profile(await me(webToken(known.sub)).expect(200))
      known.stub.status = 503
      await db.user.update({ where: { id }, data: { lastLoginAt: new Date(0) } })
      await me(webToken(known.sub)).expect(200)

      const unknown = person({ status: 503 })
      await me(webToken(unknown.sub)).expect(401)
      expect(await db.user.count({ where: { clerkUserId: unknown.sub } })).toBe(0)
      unknown.stub.status = 200
      await me(webToken(unknown.sub)).expect(200)
    })
  })
})
