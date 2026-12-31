import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const composeFile = path.join(repoRoot, "docker-compose.dokploy.yml")
const livePublishable = "pk_live_ci_aaaaaaaaaaaaaaaa"

const required = {
  POSTGRES_PASSWORD: "ci-postgres-password",
  REDIS_PASSWORD: "ci-redis-password",
  MINIO_ROOT_USER: "ci-minio",
  MINIO_ROOT_PASSWORD: "ci-minio-password",
  CLERK_SECRET_KEY: "sk_live_ci_aaaaaaaaaaaaaaaa",
  CLERK_AUTHORIZED_PARTIES: "https://survey.ringerlabs.com",
  CLERK_WEBHOOK_SIGNING_SECRET: "whsec_ci_not_a_real_value",
  CORS_ORIGIN: "https://survey.ringerlabs.com",
  APP_URL: "https://survey.ringerlabs.com",
  API_URL: "https://api.survey.ringerlabs.com",
  NEXT_PUBLIC_API_URL: "https://api.survey.ringerlabs.com",
  PHOTO_ACCESS_TOKEN_SECRET: "ci-photo-access-secret",
  METRICS_BEARER_TOKEN: "ci-metrics-token",
  DEMAND_NOTICE_PRINT_SECRET: "ci-print-secret",
}

function writeEnvFile(overrides) {
  const dir = mkdtempSync(path.join(tmpdir(), "compose-clerk-"))
  const file = path.join(dir, "compose.env")
  const merged = { ...required, ...overrides }
  const lines = Object.entries(merged)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${value ?? ""}`)
  writeFileSync(file, `${lines.join("\n")}\n`)
  return file
}

function isolatedComposeEnv() {
  const env = { ...process.env }
  for (const key of [
    ...Object.keys(required),
    "CLERK_PUBLISHABLE_KEY",
    "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
    "POSTGRES_USER",
    "POSTGRES_DB",
    "WEB_HOST",
    "API_HOST",
    "DATABASE_URL",
    "DIRECT_URL",
    "REDIS_URL",
    "DOKPLOY_ENV_FILE",
  ]) {
    delete env[key]
  }
  return env
}

function composeConfig(envFile) {
  return spawnSync(
    "docker",
    ["compose", "--env-file", envFile, "-f", composeFile, "config", "--format", "json"],
    {
      encoding: "utf8",
      cwd: repoRoot,
      env: isolatedComposeEnv(),
    }
  )
}

describe("docker-compose.dokploy.yml Clerk injection", () => {
  it("uses Dokploy .env as the default production env_file, not .env.production", () => {
    const text = readFileSync(composeFile, "utf8")
    assert.match(text, /DOKPLOY_ENV_FILE:-\.env\}/)
    assert.doesNotMatch(text, /DOKPLOY_ENV_FILE:-\.env\.production/)
    assert.doesNotMatch(text, /path:\s*\.env\.production/)
  })

  it("injects matching publishable keys when both names are set", () => {
    const result = composeConfig(
      writeEnvFile({
        CLERK_PUBLISHABLE_KEY: livePublishable,
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: livePublishable,
      })
    )
    assert.equal(result.status, 0, result.stderr)
    const api = JSON.parse(result.stdout).services.api.environment
    assert.equal(api.CLERK_PUBLISHABLE_KEY, livePublishable)
    assert.equal(api.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, livePublishable)
  })

  it("copies NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY when CLERK_PUBLISHABLE_KEY is unset", () => {
    const result = composeConfig(
      writeEnvFile({
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: livePublishable,
      })
    )
    assert.equal(result.status, 0, result.stderr)
    const api = JSON.parse(result.stdout).services.api.environment
    assert.equal(api.CLERK_PUBLISHABLE_KEY, livePublishable)
    assert.equal(api.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, livePublishable)
  })

  it("copies NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY when CLERK_PUBLISHABLE_KEY is empty", () => {
    const result = composeConfig(
      writeEnvFile({
        CLERK_PUBLISHABLE_KEY: "",
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: livePublishable,
      })
    )
    assert.equal(result.status, 0, result.stderr)
    const api = JSON.parse(result.stdout).services.api.environment
    assert.equal(api.CLERK_PUBLISHABLE_KEY, livePublishable)
  })

  it("fails closed when both publishable names are unset", () => {
    const result = composeConfig(writeEnvFile({}))
    assert.notEqual(result.status, 0)
    assert.match(`${result.stderr}\n${result.stdout}`, /CLERK_PUBLISHABLE_KEY|NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY/)
  })

  it("succeeds when the optional webhook signing secret is unset", () => {
    const result = composeConfig(
      writeEnvFile({
        CLERK_PUBLISHABLE_KEY: livePublishable,
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: livePublishable,
        CLERK_WEBHOOK_SIGNING_SECRET: undefined,
      })
    )
    assert.equal(result.status, 0, result.stderr)
  })
})
