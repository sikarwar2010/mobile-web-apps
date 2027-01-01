import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import { PRODUCTION_CLERK_FRONTEND_API, validateMobilePublicEnv } from "../src/lib/mobile-public-env.ts"
import { runMobileEnvPreflight } from "./validate-mobile-env.mjs"

function clerkKey(kind, host) {
  return `${kind}_${Buffer.from(`${host}$`, "utf8").toString("base64")}`
}

const previewKey = clerkKey("pk_test", "preview.clerk.accounts.dev")
const productionKey = clerkKey("pk_live", PRODUCTION_CLERK_FRONTEND_API)

describe("validate-mobile-env preflight", () => {
  it("fails when the Clerk key is missing", () => {
    const result = runMobileEnvPreflight({
      argv: ["node", "validate-mobile-env.mjs", "--profile", "preview"],
      env: { EXPO_PUBLIC_API_URL: "https://api-preview.example.com" },
    })
    assert.equal(result.ok, false)
    assert.equal(result.code, "CFG_CLERK_MISSING")
  })

  it("fails when the API URL is HTTP in production", () => {
    const result = validateMobilePublicEnv({
      appEnv: "production",
      apiUrl: "http://api.survey.ringerlabs.com",
      clerkPublishableKey: productionKey,
    })
    assert.equal(result.ok, false)
    assert.equal(result.code, "CFG_API_INSECURE")
  })

  it("selects the preview EAS environment for the preview profile", () => {
    const result = runMobileEnvPreflight({
      argv: ["node", "validate-mobile-env.mjs", "--profile", "preview"],
      env: {
        EXPO_PUBLIC_API_URL: "https://api-preview.example.com",
        EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: previewKey,
      },
    })
    assert.equal(result.ok, true)
    assert.equal(result.environment, "preview")
  })

  it("selects the production EAS environment for the production profile", () => {
    const result = runMobileEnvPreflight({
      argv: ["node", "validate-mobile-env.mjs", "--profile", "production"],
      env: {
        EXPO_PUBLIC_API_URL: "https://api.survey.ringerlabs.com",
        EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: productionKey,
      },
    })
    assert.equal(result.ok, true)
    assert.equal(result.environment, "production")
  })
})

describe("preflight as a process", () => {
  const script = fileURLToPath(new URL("./validate-mobile-env.mjs", import.meta.url))
  const run = (env) => spawnSync(process.execPath, [script], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } })

  it("exits 1 from the EAS hook with a code and no credential", () => {
    const result = run({
      EAS_BUILD_PROFILE: "production",
      APP_ENV: "production",
      EXPO_PUBLIC_API_URL: "https://api.survey.ringerlabs.com",
      EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: previewKey,
    })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /CFG_CLERK_ENV_MISMATCH/)
    assert.ok(!`${result.stdout}${result.stderr}`.includes(previewKey))
  })

  it("exits 1 when APP_ENV does not match the EAS profile", () => {
    const result = run({ EAS_BUILD_PROFILE: "production", APP_ENV: "development" })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /CFG_ENV_PROFILE_MISMATCH/)
  })
})
