import assert from "node:assert/strict"
import test from "node:test"

import { resolvePublicApiBaseUrl } from "./base-url.ts"

test("uses the configured public API URL", () => {
  assert.equal(resolvePublicApiBaseUrl("https://api.survey.ringerlabs.com/", "production"), "https://api.survey.ringerlabs.com")
})

test("falls back to localhost only outside production", () => {
  assert.equal(resolvePublicApiBaseUrl("", "development"), "http://localhost:4000")
})

test("fails closed in production when the public API URL is missing", () => {
  assert.throws(() => resolvePublicApiBaseUrl("", "production"), /NEXT_PUBLIC_API_URL is not configured/)
})
