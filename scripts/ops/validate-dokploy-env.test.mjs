import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "validate-dokploy-env.mjs")

const completeEnv = {
  POSTGRES_PASSWORD: "ci-postgres-password",
  REDIS_PASSWORD: "ci-redis-password",
  MINIO_ROOT_USER: "ci-minio",
  MINIO_ROOT_PASSWORD: "ci-minio-password",
  CLERK_SECRET_KEY: "sk_live_ci_aaaaaaaaaaaaaaaa",
  CLERK_PUBLISHABLE_KEY: "pk_live_Y2xlcmsuY2kuZXhhbXBsZS5jb20k",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_Y2xlcmsuY2kuZXhhbXBsZS5jb20k",
  CLERK_AUTHORIZED_PARTIES: "https://survey.ringerlabs.com",
  CORS_ORIGIN: "https://survey.ringerlabs.com",
  APP_URL: "https://survey.ringerlabs.com",
  API_URL: "https://api.survey.ringerlabs.com",
  NEXT_PUBLIC_API_URL: "https://api.survey.ringerlabs.com",
  WEB_HOST: "survey.ringerlabs.com",
  API_HOST: "api.survey.ringerlabs.com",
  PHOTO_ACCESS_TOKEN_SECRET: "ci-photo-access-secret",
  METRICS_BEARER_TOKEN: "ci-metrics-token",
  DEMAND_NOTICE_PRINT_SECRET: "ci-print-secret",
}

function writeEnvFile(overrides = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "dokploy-env-"))
  const file = path.join(dir, ".env")
  const merged = { ...completeEnv, ...overrides }
  const lines = Object.entries(merged)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${value ?? ""}`)
  writeFileSync(file, `${lines.join("\n")}\n`)
  return file
}

function runPreflight(args, extraEnv = {}) {
  const env = { ...process.env, ...extraEnv }
  for (const key of Object.keys(completeEnv)) {
    delete env[key]
  }
  return spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8",
    env,
  })
}

describe("validate-dokploy-env", () => {
  it("accepts a complete production env file", () => {
    const result = runPreflight(["--env-file", writeEnvFile()])
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /required production variables are present/)
  })

  it("rejects a missing CLERK_PUBLISHABLE_KEY", () => {
    const result = runPreflight(["--env-file", writeEnvFile({ CLERK_PUBLISHABLE_KEY: undefined })], {
      CLERK_PUBLISHABLE_KEY: "pk_live_Y2xlcmsuY2kuZXhhbXBsZS5jb20k",
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /CLERK_PUBLISHABLE_KEY is missing or empty/)
  })

  it("rejects an empty CLERK_PUBLISHABLE_KEY", () => {
    const result = runPreflight(["--env-file", writeEnvFile({ CLERK_PUBLISHABLE_KEY: "" })])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /CLERK_PUBLISHABLE_KEY is missing or empty/)
  })

  it("rejects mismatched publishable keys", () => {
    const result = runPreflight([
      "--env-file",
      writeEnvFile({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_ci_bbbbbbbbbbbbbbbb" }),
    ])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /must match/)
  })

  it("rejects pk_test_ publishable keys in production", () => {
    const result = runPreflight([
      "--env-file",
      writeEnvFile({
        CLERK_PUBLISHABLE_KEY: "pk_test_ci_aaaaaaaaaaaaaaaa",
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_ci_aaaaaaaaaaaaaaaa",
      }),
    ])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /pk_live_/)
  })

  it("rejects a cut publishable key without printing it", () => {
    const cut = "pk_live_ci_aaaaaaaaaaaaaaaa"
    const result = runPreflight([
      "--env-file",
      writeEnvFile({ CLERK_PUBLISHABLE_KEY: cut, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: cut }),
    ])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /CLERK_PUBLISHABLE_KEY is malformed/)
    assert.ok(!result.stderr.includes(cut))
  })

  it("warns about a missing maps key and rejects a wrong one", () => {
    const missing = runPreflight(["--env-file", writeEnvFile()], { NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: "" })
    assert.equal(missing.status, 0, missing.stderr)
    assert.match(missing.stderr, /NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is empty/)
    const wrong = runPreflight(["--env-file", writeEnvFile({ NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: "not-a-key" })])
    assert.notEqual(wrong.status, 0)
    assert.match(wrong.stderr, /not a Google API key/)
    const good = runPreflight([
      "--env-file",
      writeEnvFile({ NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: `AIza${"a".repeat(35)}` }),
    ])
    assert.equal(good.status, 0, good.stderr)
  })

  it("accepts a complete production env file without a webhook secret", () => {
    const result = runPreflight(["--env-file", writeEnvFile({ CLERK_WEBHOOK_SIGNING_SECRET: undefined })])
    assert.equal(result.status, 0, result.stderr)
  })

  it("reports every missing production Clerk key in one error", () => {
    const result = runPreflight([
      "--env-file",
      writeEnvFile({
        CLERK_SECRET_KEY: undefined,
        CLERK_PUBLISHABLE_KEY: "",
        CLERK_AUTHORIZED_PARTIES: undefined,
      }),
    ])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /CLERK_SECRET_KEY is missing or empty/)
    assert.match(result.stderr, /CLERK_PUBLISHABLE_KEY is missing or empty/)
    assert.match(result.stderr, /CLERK_AUTHORIZED_PARTIES is missing or empty/)
  })

  it("reports presence without printing secret values", () => {
    const secret = "pk_live_Y2xlcmsuY2kuZXhhbXBsZS5jb20k"
    const result = runPreflight(["--env-file", writeEnvFile(), "--report-presence"])
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /CLERK_PUBLISHABLE_KEY SET/)
    assert.match(result.stdout, /NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY SET/)
    assert.doesNotMatch(result.stdout, new RegExp(secret))
    assert.doesNotMatch(result.stderr, new RegExp(secret))
  })

  it("asks for a strong Grafana password only when monitoring is on", () => {
    const weak = runPreflight(["--env-file", writeEnvFile({ COMPOSE_PROFILES: "monitoring" })])
    assert.notEqual(weak.status, 0)
    assert.match(weak.stderr, /GRAFANA_ADMIN_PASSWORD/)
    const strong = { COMPOSE_PROFILES: "monitoring", GRAFANA_ADMIN_PASSWORD: "ci-grafana-password" }
    assert.equal(runPreflight(["--env-file", writeEnvFile(strong)]).status, 0)
  })
})
