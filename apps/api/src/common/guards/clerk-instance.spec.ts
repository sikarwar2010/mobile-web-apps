import { afterEach, describe, expect, it, jest } from "@jest/globals"
import { Logger, UnauthorizedException } from "@nestjs/common"
import type { ConfigService } from "@nestjs/config"
import {
  assertSessionAuthorizedParty,
  classifyTokenVerificationError,
  clerkInstances,
  formatSessionTokenDiagnostics,
  sessionTokenDiagnostics,
  unauthorizedMessageForVerifyKind,
} from "./clerk-instance.js"

describe("assertSessionAuthorizedParty", () => {
  const webParties = ["https://admin.sdvedutech.in", "https://portal.nppetah.in"]

  it("accepts a missing azp when an allowlist is configured (Expo/native)", () => {
    expect(() => assertSessionAuthorizedParty(undefined, webParties)).not.toThrow()
  })

  it("accepts an empty azp when an allowlist is configured", () => {
    expect(() => assertSessionAuthorizedParty("   ", webParties)).not.toThrow()
  })

  it("accepts a listed web azp", () => {
    expect(() => assertSessionAuthorizedParty("https://admin.sdvedutech.in", webParties)).not.toThrow()
  })

  it("rejects an azp that is not on the allowlist", () => {
    expect(() => assertSessionAuthorizedParty("https://evil.example", webParties)).toThrow(UnauthorizedException)
    expect(() => assertSessionAuthorizedParty("https://evil.example", webParties)).toThrow(/authorized party/i)
  })

  it("skips enforcement when the allowlist is empty", () => {
    expect(() => assertSessionAuthorizedParty("https://evil.example", [])).not.toThrow()
    expect(() => assertSessionAuthorizedParty(undefined, [])).not.toThrow()
  })
})

describe("clerkInstances", () => {
  const configFor = (env: Record<string, string>) => ({ get: (key: string) => env[key] }) as unknown as ConfigService

  afterEach(() => {
    jest.restoreAllMocks()
  })

  function load(env: Record<string, string>) {
    const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined)
    const error = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined)
    jest.spyOn(Logger.prototype, "log").mockImplementation(() => undefined)
    return { names: clerkInstances(configFor(env)).map(instance => instance.name), warn, error }
  }

  it("warns about a missing portal key only in production", () => {
    const local = load({ NODE_ENV: "development", CLERK_SECRET_KEY: "sk_test_a" })
    expect(local.names).toEqual(["admin"])
    expect(local.warn).not.toHaveBeenCalled()

    const production = load({ NODE_ENV: "production", CLERK_SECRET_KEY: "sk_live_a" })
    expect(production.names).toEqual(["admin"])
    expect(production.warn).toHaveBeenCalledWith(expect.stringContaining("PORTAL_CLERK_SECRET_KEY is not set"))
  })

  it("skips a portal key that equals the admin key", () => {
    const { names, error } = load({ CLERK_SECRET_KEY: "sk_test_a", PORTAL_CLERK_SECRET_KEY: "sk_test_a" })
    expect(names).toEqual(["admin"])
    expect(error).toHaveBeenCalledWith(expect.stringContaining("equals CLERK_SECRET_KEY"))
  })

  it("loads a separate portal key", () => {
    expect(load({ CLERK_SECRET_KEY: "sk_test_a", PORTAL_CLERK_SECRET_KEY: "sk_test_b" }).names).toEqual([
      "admin",
      "portal",
    ])
  })

  it("compares the web publishable key with the secret key outside production", () => {
    const { error } = load({
      NODE_ENV: "development",
      CLERK_SECRET_KEY: "sk_test_a",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_a",
    })
    expect(error).toHaveBeenCalledWith(expect.stringContaining("different Clerk environments"))
  })
})

describe("session token diagnostics", () => {
  it("formats log-safe claims without inventing values", () => {
    const d = sessionTokenDiagnostics({
      iss: "https://clerk.sdvedutech.in",
      azp: "https://admin.sdvedutech.in",
      sub: "user_abc",
      sid: "sess_xyz",
    })
    expect(formatSessionTokenDiagnostics(d)).toBe(
      "iss=https://clerk.sdvedutech.in azp=https://admin.sdvedutech.in sub=user_abc sid=sess_xyz"
    )
  })

  it("marks absent claims explicitly", () => {
    expect(formatSessionTokenDiagnostics(sessionTokenDiagnostics({}))).toBe(
      "iss=absent azp=absent sub=absent sid=absent"
    )
  })
})

describe("unauthorizedMessageForVerifyKind", () => {
  it("returns distinct copy for expired, azp, and invalid failures", () => {
    expect(unauthorizedMessageForVerifyKind("expired")).toMatch(/expired/i)
    expect(unauthorizedMessageForVerifyKind("authorized_party")).toMatch(/CLERK_AUTHORIZED_PARTIES/)
    expect(unauthorizedMessageForVerifyKind("invalid")).toMatch(/same Clerk instance/i)
  })
})

describe("classifyTokenVerificationError", () => {
  it("classifies UnauthorizedException authorized-party messages", () => {
    expect(
      classifyTokenVerificationError(
        new UnauthorizedException(
          "Session token authorized party is not allowed for this API. Ask an administrator to review CLERK_AUTHORIZED_PARTIES."
        )
      )
    ).toBe("authorized_party")
  })
})
