import assert from "node:assert/strict"
import { test } from "node:test"
import { rateLimitDelayMs } from "./rate-limit.ts"

test("waits at least as long as the server asked, with a bounded spread", () => {
  assert.equal(
    rateLimitDelayMs("20", () => 0),
    20_000
  )
  assert.equal(
    rateLimitDelayMs("20", () => 1),
    23_000
  )
  assert.equal(
    rateLimitDelayMs(undefined, () => 1),
    1_250
  )
})

test("does not leave a screen waiting for more than one rate-limit window", () => {
  assert.equal(rateLimitDelayMs("600"), null)
})
