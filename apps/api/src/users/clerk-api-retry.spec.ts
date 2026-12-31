import { describe, expect, it, jest } from "@jest/globals"
import { isClerkRateLimited, withClerkRateLimitRetry } from "./clerk-api-retry.js"

describe("withClerkRateLimitRetry", () => {
  it("retries HTTP 429 with backoff and then succeeds", async () => {
    const sleep = jest.fn<(ms: number) => Promise<void>>(() => Promise.resolve())
    const operation = jest
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(Object.assign(new Error("Too Many Requests"), { status: 429 }))
      .mockResolvedValueOnce("ok")

    await expect(withClerkRateLimitRetry(operation, { sleep, baseDelayMs: 10 })).resolves.toBe("ok")
    expect(operation).toHaveBeenCalledTimes(2)
    expect(sleep).toHaveBeenCalledWith(10)
  })

  it("does not retry non-rate-limit failures", async () => {
    const sleep = jest.fn<(ms: number) => Promise<void>>(() => Promise.resolve())
    const operation = jest
      .fn<() => Promise<string>>()
      .mockRejectedValue(Object.assign(new Error("nope"), { status: 503 }))

    await expect(withClerkRateLimitRetry(operation, { sleep })).rejects.toThrow("nope")
    expect(operation).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()
  })

  it("classifies Clerk rate-limit errors", () => {
    expect(isClerkRateLimited({ status: 429 })).toBe(true)
    expect(isClerkRateLimited(new Error("rate limit exceeded"))).toBe(true)
    expect(isClerkRateLimited({ status: 404 })).toBe(false)
  })
})
