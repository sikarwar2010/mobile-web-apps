import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { syncBackoffMs } from "../../features/surveys/offline/sync-survey.ts"
import { isAutosaveAutoRetryable } from "../../features/surveys/lib/autosave-retry.ts"
import { parseRetryAfterMs, queryRetryDelayMs, shouldRetryQuery } from "./retry.ts"

const failure = (statusCode: number, retryAfterMs: number | null = null) => ({ statusCode, retryAfterMs })

describe("rate limits", () => {
  it("reads Retry-After as seconds or as a date", () => {
    assert.equal(parseRetryAfterMs("42"), 42_000)
    assert.equal(parseRetryAfterMs("Fri, 01 Jan 2027 00:00:10 GMT", Date.UTC(2027, 0, 1)), 10_000)
    for (const value of [null, "", "0", "soon", "-3"]) assert.equal(parseRetryAfterMs(value), null)
  })

  it("repeats a read once after a 429, and only when told when", () => {
    assert.equal(shouldRetryQuery(0, failure(429, 30_000)), true)
    assert.equal(shouldRetryQuery(1, failure(429, 30_000)), false)
    assert.equal(shouldRetryQuery(0, failure(429)), false)
    assert.equal(shouldRetryQuery(0, failure(429, 600_000)), false)
  })

  it("never repeats a permanent refusal and bounds the rest", () => {
    for (const status of [400, 401, 403, 404, 409, 422]) assert.equal(shouldRetryQuery(0, failure(status)), false)
    assert.deepEqual([0, 1, 2].map((n) => shouldRetryQuery(n, failure(503))), [true, true, false])
  })

  it("never comes back sooner than the server asked", () => {
    assert.equal(queryRetryDelayMs(0, failure(429, 30_000), () => 0), 30_000)
    assert.equal(syncBackoffMs(1, 42_000, () => 0), 42_000)
    assert.equal(syncBackoffMs(1, null, () => 1), 6_000)
    assert.equal(isAutosaveAutoRetryable({ kind: "http", statusCode: 429, retryAfterMs: 5_000 }), true)
  })
})
