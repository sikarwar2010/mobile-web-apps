import { beforeEach, describe, expect, it, jest } from "@jest/globals"

const verifySessionToken = jest.fn<(token: string) => Promise<{ sub: string }>>()
jest.unstable_mockModule("./clerk-instance.js", () => ({ verifySessionToken }))
const { verifyRequestToken } = await import("./request-token.js")

const admin = { name: "admin" as const, secretKey: "sk", authorizedParties: [] }
const portal = { ...admin, name: "portal" as const }

describe("verifyRequestToken", () => {
  beforeEach(() => verifySessionToken.mockReset())

  it("verifies once when both guards ask about the same request", async () => {
    verifySessionToken.mockResolvedValue({ sub: "user_a" })
    const request = {}
    await verifyRequestToken(request, "t", admin, 0)
    await expect(verifyRequestToken(request, "t", admin, 0)).resolves.toEqual({ sub: "user_a" })
    expect(verifySessionToken).toHaveBeenCalledTimes(1)
  })

  it("never reuses a result for another request, token or Clerk instance", async () => {
    verifySessionToken.mockResolvedValue({ sub: "user_a" })
    const request = {}
    await verifyRequestToken(request, "t", admin, 0)
    await verifyRequestToken(request, "other", admin, 0)
    await verifyRequestToken(request, "t", portal, 0)
    await verifyRequestToken({}, "t", admin, 0)
    expect(verifySessionToken).toHaveBeenCalledTimes(4)
  })

  it("rejects the second caller too", async () => {
    verifySessionToken.mockRejectedValue(new Error("expired"))
    const request = {}
    await expect(verifyRequestToken(request, "t", admin, 0)).rejects.toThrow("expired")
    await expect(verifyRequestToken(request, "t", admin, 0)).rejects.toThrow("expired")
    expect(verifySessionToken).toHaveBeenCalledTimes(1)
  })
})
