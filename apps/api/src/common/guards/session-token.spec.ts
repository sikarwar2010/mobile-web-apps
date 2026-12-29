import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals"
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto"
import { classifyTokenVerificationError, verifySessionToken, type ClerkInstance } from "./clerk-instance.js"

/** Signed RS256 sessions checked by Clerk's own verifier. Only the JWKS download is replaced. */
describe("verifySessionToken", () => {
  const kid = `ins_${randomUUID()}`
  const signing = generateKeyPairSync("rsa", { modulusLength: 2048 })
  const foreign = generateKeyPairSync("rsa", { modulusLength: 2048 })
  const instance: ClerkInstance = {
    name: "admin",
    secretKey: `sk_test_${randomUUID()}`,
    authorizedParties: ["https://admin.example.test"],
  }
  const realFetch = globalThis.fetch
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")

  function session(claims: Record<string, unknown> = {}, key = signing.privateKey): string {
    const now = Math.floor(Date.now() / 1000)
    const head = encode({ alg: "RS256", typ: "JWT", kid })
    const body = encode({
      iss: "https://clerk.example.test",
      sub: "user_1",
      sid: "sess_1",
      iat: now - 5,
      nbf: now - 5,
      exp: now + 60,
      ...claims,
    })
    return `${head}.${body}.${createSign("RSA-SHA256").update(`${head}.${body}`).sign(key, "base64url")}`
  }

  const failure = async (token: string) => {
    const error: unknown = await verifySessionToken(token, instance, 5_000).then(
      () => null,
      (err: unknown) => err
    )
    return error === null ? "accepted" : classifyTokenVerificationError(error)
  }

  beforeAll(() => {
    const jwk = { ...signing.publicKey.export({ format: "jwk" }), kid, use: "sig", alg: "RS256" }
    globalThis.fetch = jest.fn(() => Promise.resolve(Response.json({ keys: [jwk] })))
  })

  afterAll(() => {
    globalThis.fetch = realFetch
  })

  it("accepts a valid web session and a native session without azp", async () => {
    await expect(
      verifySessionToken(session({ azp: "https://admin.example.test" }), instance, 5_000)
    ).resolves.toMatchObject({ sub: "user_1" })
    await expect(verifySessionToken(session(), instance, 5_000)).resolves.toMatchObject({ sub: "user_1" })
  })

  it("rejects an expired session", async () => {
    const now = Math.floor(Date.now() / 1000)
    expect(await failure(session({ iat: now - 120, nbf: now - 120, exp: now - 60 }))).toBe("expired")
  })

  it("rejects a session issued for another origin", async () => {
    expect(await failure(session({ azp: "https://evil.example.test" }))).toBe("authorized_party")
  })

  it("rejects a token signed by another key", async () => {
    expect(await failure(session({}, foreign.privateKey))).toBe("invalid")
  })

  it("rejects a token whose claims were changed after signing", async () => {
    const [head, , signature] = session().split(".")
    const forged = encode({ sub: "user_admin", iat: 0, nbf: 0, exp: 4_102_444_800, iss: "https://clerk.example.test" })
    expect(await failure(`${head}.${forged}.${signature}`)).toBe("invalid")
  })

  it("rejects an unsigned token", async () => {
    const [, body] = session().split(".")
    expect(await failure(`${encode({ alg: "none", typ: "JWT", kid })}.${body}.`)).toBe("invalid")
  })
})
