/**
 * Loads app.config.ts through the real Expo CLI, exactly as EAS does.
 * Unit tests of the validator cannot catch a config that Expo fails to load.
 */
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createRequire } from "node:module"
import path from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import { PRODUCTION_CLERK_FRONTEND_API } from "../src/lib/mobile-public-env.ts"

const MOBILE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const EXPO_CLI = createRequire(path.join(MOBILE_ROOT, "package.json")).resolve("expo/bin/cli")

const clerkKey = (kind, host) => `${kind}_${Buffer.from(`${host}$`).toString("base64")}`
const LIVE_KEY = clerkKey("pk_live", PRODUCTION_CLERK_FRONTEND_API)
const TEST_KEY = clerkKey("pk_test", "preview.clerk.accounts.dev")
const API = "https://api.survey.ringerlabs.com"

function loadConfig(vars, args = ["config", "--json"]) {
  const env = { ...process.env, EXPO_NO_DOTENV: "1", EXPO_NO_TELEMETRY: "1" }
  for (const name of ["APP_ENV", "EAS_BUILD", "EAS_BUILD_PROFILE", "EXPO_PUBLIC_API_URL", "EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY", "EXPO_PUBLIC_GOOGLE_MAPS_API_KEY", "EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY", "EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY"]) {
    delete env[name]
  }
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [EXPO_CLI, ...args], { cwd: MOBILE_ROOT, env: { ...env, ...vars } })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => (stdout += chunk))
    child.stderr.on("data", (chunk) => (stderr += chunk))
    child.on("error", reject)
    child.on("close", (status) => resolve({ status, stdout, stderr }))
  })
}

describe("app.config.ts through Expo CLI", { concurrency: 3 }, () => {
  for (const appEnv of ["preview", "production"]) {
    it(`stamps the runtime fallback for ${appEnv}`, async () => {
      const result = await loadConfig({
        APP_ENV: appEnv,
        EXPO_PUBLIC_API_URL: API,
        EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_KEY,
      })
      assert.equal(result.status, 0, result.stderr)
      const { extra, owner, slug, android } = JSON.parse(result.stdout)
      assert.equal(extra.appEnv, appEnv)
      assert.equal(extra.expoPublic.apiUrl, API)
      assert.equal(extra.expoPublic.clerkPublishableKey, LIVE_KEY)
      assert.equal(extra.eas.projectId, "53453590-e236-449b-bb48-4a79c575ed2d")
      assert.equal(`${owner}/${slug}`, "sikarwar2010/mobile")
      assert.equal(android.package, "com.ringerlabs.surveymobile")
    })
  }

  const release = { APP_ENV: "preview", EXPO_PUBLIC_API_URL: API, EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_KEY }
  const introspect = ["config", "--json", "--type", "introspect"]

  it("puts each platform's maps key in its own native project", async () => {
    const [android, ios] = ["a", "i"].map((fill) => `AIza${fill.repeat(35)}`)
    const result = await loadConfig(
      { ...release, EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY: android, EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY: ios },
      introspect
    )
    assert.equal(result.status, 0, result.stderr)
    const native = JSON.parse(result.stdout)._internal.modResults
    const metaData = native.android.manifest.manifest.application[0]["meta-data"].map((item) => item.$)
    assert.deepEqual(
      metaData.filter((item) => item["android:name"] === "com.google.android.geo.API_KEY").map((i) => i["android:value"]),
      [android]
    )
    assert.ok(!JSON.stringify(native.android).includes(ios))
    assert.equal(native.ios.infoPlist.GMSApiKey, ios)
  })

  it("builds without a maps key but refuses one that is not a Google key", async () => {
    const none = await loadConfig(release, introspect)
    assert.equal(none.status, 0, none.stderr)
    assert.ok(!none.stdout.includes("geo.API_KEY"))
    const bad = await loadConfig({ ...release, EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY: "YOUR_KEY_HERE" })
    assert.notEqual(bad.status, 0)
    assert.match(bad.stderr, /CFG_MAPS_INVALID/)
  })

  for (const appEnv of ["preview", "production"]) {
    // `eas build` reads the config with only the eas.json env first, to learn the project ID. Throwing there breaks
    // every build, whatever variables EAS holds.
    it(`lets EAS CLI read the project ID for ${appEnv} before it downloads the variables`, async () => {
      const result = await loadConfig({ APP_ENV: appEnv })
      assert.equal(result.status, 0, result.stderr)
      assert.equal(JSON.parse(result.stdout).extra.eas.projectId, "53453590-e236-449b-bb48-4a79c575ed2d")
      assert.match(result.stderr, /CFG_API_MISSING/)
    })

    it(`stops the ${appEnv} build on the EAS server without variables`, async () => {
      const result = await loadConfig({ APP_ENV: appEnv, EAS_BUILD: "true" })
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, /CFG_API_MISSING/)
    })
  }

  it("stops a local release bundle without variables", async () => {
    const result = await loadConfig({ APP_ENV: "production" }, ["export", "--platform", "android"])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /CFG_API_MISSING/)
  })

  it("loads without any variables in development", async () => {
    const result = await loadConfig({})
    assert.equal(result.status, 0, result.stderr)
    assert.equal(JSON.parse(result.stdout).extra.appEnv, "development")
  })

  it("stops when the Clerk key is missing", async () => {
    const result = await loadConfig({ APP_ENV: "preview", EXPO_PUBLIC_API_URL: API })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /CFG_CLERK_MISSING/)
  })

  it("stops on a test key with the production API and never prints the key", async () => {
    const result = await loadConfig({
      APP_ENV: "preview",
      EXPO_PUBLIC_API_URL: API,
      EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: TEST_KEY,
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /CFG_CLERK_ENV_MISMATCH/)
    assert.ok(!`${result.stdout}${result.stderr}`.includes(TEST_KEY))
  })
})
