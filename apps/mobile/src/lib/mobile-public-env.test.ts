import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  PRODUCTION_CLERK_FRONTEND_API,
  assertEasProfileEnvironment,
  decodeClerkPublishableKey,
  validateMobilePublicEnv,
  resolveMapsKeys,
  validateMapsKeys,
} from "./mobile-public-env.ts"

function clerkKey(kind: "pk_test" | "pk_live", host: string): string {
  return `${kind}_${btoa(`${host}$`)}`
}

const previewKey = clerkKey("pk_test", "preview.clerk.accounts.dev")
const productionKey = clerkKey("pk_live", PRODUCTION_CLERK_FRONTEND_API)
const otherLiveKey = clerkKey("pk_live", "clerk.example.com")

describe("decodeClerkPublishableKey", () => {
  it("rejects a missing key", () => {
    assert.deepEqual(decodeClerkPublishableKey(""), { error: "CFG_CLERK_MISSING" })
    assert.deepEqual(decodeClerkPublishableKey(undefined), { error: "CFG_CLERK_MISSING" })
  })

  it("rejects placeholder keys", () => {
    assert.deepEqual(decodeClerkPublishableKey("pk_test_REPLACE_ME"), { error: "CFG_CLERK_PLACEHOLDER" })
    assert.deepEqual(decodeClerkPublishableKey("pk_test_ci"), { error: "CFG_CLERK_PLACEHOLDER" })
  })

  it("rejects malformed keys", () => {
    assert.deepEqual(decodeClerkPublishableKey("not-a-clerk-key"), { error: "CFG_CLERK_MALFORMED" })
    assert.deepEqual(decodeClerkPublishableKey("pk_live_%%%%"), { error: "CFG_CLERK_MALFORMED" })
  })

  it("decodes a well-formed key", () => {
    assert.deepEqual(decodeClerkPublishableKey(productionKey), {
      kind: "pk_live",
      frontendApi: PRODUCTION_CLERK_FRONTEND_API,
    })
  })
})

describe("validateMobilePublicEnv", () => {
  it("requires a Clerk key for preview", () => {
    const result = validateMobilePublicEnv({
      appEnv: "preview",
      apiUrl: "https://api-preview.example.com",
      clerkPublishableKey: "",
    })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.code, "CFG_CLERK_MISSING")
  })

  it("rejects an invalid Clerk key", () => {
    const result = validateMobilePublicEnv({
      appEnv: "preview",
      apiUrl: "https://api-preview.example.com",
      clerkPublishableKey: "pk_test_not-valid",
    })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.code, "CFG_CLERK_MALFORMED")
  })

  it("rejects a test Clerk key against the production API", () => {
    const result = validateMobilePublicEnv({
      appEnv: "preview",
      apiUrl: "https://api.survey.ringerlabs.com",
      clerkPublishableKey: previewKey,
    })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.code, "CFG_CLERK_ENV_MISMATCH")
  })

  it("rejects a live Clerk key for the wrong Frontend API in production", () => {
    const result = validateMobilePublicEnv({
      appEnv: "production",
      apiUrl: "https://api.survey.ringerlabs.com",
      clerkPublishableKey: otherLiveKey,
    })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.code, "CFG_CLERK_ENV_MISMATCH")
  })

  it("requires an API URL for preview and production", () => {
    const preview = validateMobilePublicEnv({
      appEnv: "preview",
      apiUrl: "",
      clerkPublishableKey: previewKey,
    })
    const production = validateMobilePublicEnv({
      appEnv: "production",
      clerkPublishableKey: productionKey,
    })
    assert.equal(preview.ok, false)
    assert.equal(production.ok, false)
    if (!preview.ok) assert.equal(preview.code, "CFG_API_MISSING")
    if (!production.ok) assert.equal(production.code, "CFG_API_MISSING")
  })

  it("rejects HTTP URLs in preview and production", () => {
    const preview = validateMobilePublicEnv({
      appEnv: "preview",
      apiUrl: "http://api.survey.ringerlabs.com",
      clerkPublishableKey: productionKey,
    })
    const production = validateMobilePublicEnv({
      appEnv: "production",
      apiUrl: "http://localhost:4000",
      clerkPublishableKey: productionKey,
    })
    assert.equal(preview.ok, false)
    assert.equal(production.ok, false)
    if (!preview.ok) assert.equal(preview.code, "CFG_API_INSECURE")
    if (!production.ok) assert.equal(production.code, "CFG_API_INSECURE")
  })

  it("accepts preview staging HTTPS with a matching test Clerk key", () => {
    const result = validateMobilePublicEnv({
      appEnv: "preview",
      apiUrl: "https://api-preview.example.com/",
      clerkPublishableKey: previewKey,
    })
    assert.equal(result.ok, true)
  })

  it("accepts production HTTPS with the production Clerk instance", () => {
    const result = validateMobilePublicEnv({
      appEnv: "production",
      apiUrl: "https://api.survey.ringerlabs.com",
      clerkPublishableKey: productionKey,
    })
    assert.equal(result.ok, true)
    if (result.ok) {
      assert.equal(result.clerkFrontendApi, PRODUCTION_CLERK_FRONTEND_API)
    }
  })

  it("allows development localhost with a well-formed test Clerk key", () => {
    const result = validateMobilePublicEnv({
      appEnv: "development",
      apiUrl: "http://10.0.2.2:4000",
      clerkPublishableKey: previewKey,
    })
    assert.equal(result.ok, true)
  })
})

describe("assertEasProfileEnvironment", () => {
  it("accepts matching preview and production environments", () => {
    assert.deepEqual(assertEasProfileEnvironment({ profile: "preview", environment: "preview" }), { ok: true })
    assert.deepEqual(assertEasProfileEnvironment({ profile: "production", environment: "production" }), {
      ok: true,
    })
  })

  it("rejects a mismatched EAS environment", () => {
    const result = assertEasProfileEnvironment({ profile: "preview", environment: "production" })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.code, "CFG_ENV_PROFILE_MISMATCH")
  })
})

describe("build and runtime agreement", () => {
  it("accepts keys without base64 padding, as Clerk issues them", () => {
    for (const host of ["a.clerk.accounts.dev", "ab.clerk.accounts.dev", "abc.clerk.accounts.dev"]) {
      const key = clerkKey("pk_test", host).replace(/=+$/, "")
      assert.deepEqual(decodeClerkPublishableKey(key), { kind: "pk_test", frontendApi: host })
    }
  })

  it("rejects stray characters that Buffer would silently skip", () => {
    assert.deepEqual(decodeClerkPublishableKey(`${previewKey.slice(0, 20)}\n${previewKey.slice(20)}`), {
      error: "CFG_CLERK_MALFORMED",
    })
  })

  it("rejects another API host in production", () => {
    const result = validateMobilePublicEnv({
      appEnv: "production",
      apiUrl: "https://api-preview.example.com",
      clerkPublishableKey: productionKey,
    })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.code, "CFG_API_ENV_MISMATCH")
  })

  it("rejects local hosts over HTTPS and unparsable URLs in preview", () => {
    const code = (apiUrl: string) => {
      const result = validateMobilePublicEnv({ appEnv: "preview", apiUrl, clerkPublishableKey: previewKey })
      return result.ok ? "ok" : result.code
    }
    for (const host of ["localhost", "127.0.0.2", "10.0.2.2", "10.0.3.2", "[::1]"]) {
      assert.equal(code(`https://${host}:4000`), "CFG_API_INSECURE")
    }
    assert.equal(code("not a url"), "CFG_API_INVALID")
  })
})

describe("Google Maps keys", () => {
  const key = (fill: string) => `AIza${fill.repeat(35)}`

  it("keeps the platform keys apart and falls back to the shared one", () => {
    assert.deepEqual(resolveMapsKeys({ EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY: ` ${key("a")} ` }), {
      android: key("a"),
      ios: "",
    })
    assert.deepEqual(
      resolveMapsKeys({ EXPO_PUBLIC_GOOGLE_MAPS_API_KEY: key("s"), EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY: key("i") }),
      { android: key("s"), ios: key("i") }
    )
  })

  it("accepts no key and refuses a placeholder without printing it", () => {
    assert.equal(validateMapsKeys({ android: "", ios: "" }).ok, true)
    assert.equal(validateMapsKeys({ android: key("a"), ios: key("i") }).ok, true)
    const bad = validateMapsKeys({ android: key("a"), ios: "YOUR_KEY_HERE" })
    assert.ok(!bad.ok && bad.code === "CFG_MAPS_INVALID" && !bad.message.includes("YOUR_KEY"))
  })
})
