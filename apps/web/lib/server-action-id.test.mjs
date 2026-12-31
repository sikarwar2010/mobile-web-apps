import assert from "node:assert/strict"
import test from "node:test"

import {
  SERVER_REFERENCE_ID_LENGTH,
  isMalformedServerActionHeader,
  mightBeServerReferenceId,
} from "./server-action-id.ts"

test("installed Next.js helper rejects the scanner id x", () => {
  assert.equal(mightBeServerReferenceId("x"), false)
  assert.equal(isMalformedServerActionHeader("x"), true)
})

test("installed Next.js helper accepts an id of the current format length", () => {
  const valid = "a".repeat(SERVER_REFERENCE_ID_LENGTH)
  assert.equal(mightBeServerReferenceId(valid), true)
  assert.equal(isMalformedServerActionHeader(valid), false)
})

test("missing Next-Action header is not treated as a malformed action request", () => {
  assert.equal(isMalformedServerActionHeader(null), false)
})

test("empty Next-Action header is malformed", () => {
  assert.equal(isMalformedServerActionHeader(""), true)
  assert.equal(isMalformedServerActionHeader("   "), true)
})
