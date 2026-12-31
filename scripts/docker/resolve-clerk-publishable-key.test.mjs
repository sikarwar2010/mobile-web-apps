import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import path from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "resolve-clerk-publishable-key.mjs")
const livePublishable = "pk_live_ci_aaaaaaaaaaaaaaaa"
const otherLivePublishable = "pk_live_ci_bbbbbbbbbbbbbbbb"
const testPublishable = "pk_test_ci_aaaaaaaaaaaaaaaa"

function runResolver(env) {
  return spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  })
}

describe("resolve-clerk-publishable-key", () => {
  it("copies NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY onto CLERK_PUBLISHABLE_KEY when the API name is empty", () => {
    const result = runResolver({
      NODE_ENV: "production",
      CLERK_PUBLISHABLE_KEY: "",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: livePublishable,
    })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout.trim(), livePublishable)
    assert.match(result.stderr, /CLERK_PUBLISHABLE_KEY EMPTY/)
    assert.match(result.stderr, /NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY SET/)
    assert.doesNotMatch(result.stderr, new RegExp(livePublishable))
    assert.doesNotMatch(result.stdout, /EMPTY|SET/)
  })

  it("accepts matching production pk_live_ keys", () => {
    const result = runResolver({
      NODE_ENV: "production",
      CLERK_PUBLISHABLE_KEY: livePublishable,
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: livePublishable,
    })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout.trim(), livePublishable)
    assert.match(result.stderr, /kind=pk_live/)
    assert.doesNotMatch(result.stderr, new RegExp(livePublishable))
  })

  it("fails closed in production when both publishable names are empty", () => {
    const result = runResolver({
      NODE_ENV: "production",
      CLERK_PUBLISHABLE_KEY: "",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "",
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /CLERK_PUBLISHABLE_KEY/)
    assert.equal(result.stdout.trim(), "")
  })

  it("fails closed in production when the two publishable names differ", () => {
    const result = runResolver({
      NODE_ENV: "production",
      CLERK_PUBLISHABLE_KEY: livePublishable,
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: otherLivePublishable,
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /must match/)
    assert.doesNotMatch(result.stderr, new RegExp(livePublishable))
    assert.doesNotMatch(result.stderr, new RegExp(otherLivePublishable))
  })

  it("fails closed in production when the resolved key is not pk_live_", () => {
    const result = runResolver({
      NODE_ENV: "production",
      CLERK_PUBLISHABLE_KEY: testPublishable,
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: testPublishable,
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /pk_live_/)
    assert.doesNotMatch(result.stderr, new RegExp(testPublishable))
  })
})
