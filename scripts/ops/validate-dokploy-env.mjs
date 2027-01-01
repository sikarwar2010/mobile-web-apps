#!/usr/bin/env node
/**
 * Fail-closed production env preflight for Dokploy Compose.
 * Prints variable names and reasons only. Never prints secret values.
 *
 * Usage:
 *   node ./scripts/ops/validate-dokploy-env.mjs
 *   node ./scripts/ops/validate-dokploy-env.mjs --env-file .env
 *   node ./scripts/ops/validate-dokploy-env.mjs --env-file .env --report-presence
 */
import fs from "node:fs"
import path from "node:path"

const PLACEHOLDER = /REPLACE_ME|CHANGE_ME|YOUR_|placeholder|example\.com/i

const REQUIRED = [
  "POSTGRES_PASSWORD",
  "REDIS_PASSWORD",
  "MINIO_ROOT_USER",
  "MINIO_ROOT_PASSWORD",
  "CLERK_SECRET_KEY",
  "CLERK_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
  "CLERK_AUTHORIZED_PARTIES",
  "CORS_ORIGIN",
  "APP_URL",
  "API_URL",
  "NEXT_PUBLIC_API_URL",
  "WEB_HOST",
  "API_HOST",
  "PHOTO_ACCESS_TOKEN_SECRET",
  "METRICS_BEARER_TOKEN",
  "DEMAND_NOTICE_PRINT_SECRET",
]

function parseEnvFile(filePath) {
  const values = {}
  const text = fs.readFileSync(filePath, "utf8")
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const eq = line.indexOf("=")
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    values[key] = value
  }
  return values
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname
  } catch {
    return ""
  }
}

function isBlank(value) {
  return value === undefined || value === null || String(value).trim() === ""
}

function clerkKind(value) {
  const trimmed = String(value ?? "").trim()
  if (trimmed.startsWith("pk_live_")) return "live-publishable"
  if (trimmed.startsWith("pk_test_")) return "test-publishable"
  if (trimmed.startsWith("sk_live_")) return "live-secret"
  if (trimmed.startsWith("sk_test_")) return "test-secret"
  return "unknown"
}

/** Clerk packs its own address into the key, so a cut or mistyped key is visible before every page answers 500. */
function isReadableClerkKey(value) {
  const address = Buffer.from(value.replace(/^pk_(live|test)_/, ""), "base64").toString("latin1")
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+\$$/i.test(address)
}

const args = process.argv.slice(2)
const fileFlag = args.indexOf("--env-file")
const envFile = fileFlag >= 0 ? args[fileFlag + 1] : ""
const reportPresence = args.includes("--report-presence")

// `--env-file` is the Dokploy `.env` source of truth. Do not fill missing names
// from the operator shell, or a leftover process env can hide an empty file key.
const merged = envFile ? {} : { ...process.env }
if (envFile) {
  const resolved = path.resolve(envFile)
  if (!fs.existsSync(resolved)) {
    console.error(`validate-dokploy-env: env file not found: ${resolved}`)
    process.exit(1)
  }
  Object.assign(merged, parseEnvFile(resolved))
}

const errors = []

if (reportPresence) {
  for (const key of REQUIRED) {
    const value = merged[key]
    console.log(`${key} ${isBlank(value) ? "EMPTY" : "SET"}`)
  }
}

for (const key of REQUIRED) {
  const value = merged[key]
  if (isBlank(value)) {
    errors.push(`${key} is missing or empty`)
    continue
  }
  if (PLACEHOLDER.test(String(value))) {
    errors.push(`${key} still contains a placeholder`)
  }
}

const publishable = String(merged.CLERK_PUBLISHABLE_KEY ?? "").trim()
const nextPublic = String(merged.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "").trim()
const secret = String(merged.CLERK_SECRET_KEY ?? "").trim()

if (publishable && clerkKind(publishable) !== "live-publishable") {
  errors.push("CLERK_PUBLISHABLE_KEY must be a pk_live_ production key")
}
if (nextPublic && clerkKind(nextPublic) !== "live-publishable") {
  errors.push("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY must be a pk_live_ production key")
}
for (const [name, key] of [
  ["CLERK_PUBLISHABLE_KEY", publishable],
  ["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", nextPublic],
]) {
  if (clerkKind(key) === "live-publishable" && !PLACEHOLDER.test(key) && !isReadableClerkKey(key)) {
    errors.push(`${name} is malformed. Copy the whole key again from the Clerk Dashboard`)
  }
}
if (secret && clerkKind(secret) !== "live-secret") {
  errors.push("CLERK_SECRET_KEY must be a sk_live_ production key")
}
if (publishable && nextPublic && publishable !== nextPublic) {
  errors.push("CLERK_PUBLISHABLE_KEY and NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY must match")
}
if (
  (clerkKind(publishable) === "live-publishable" && clerkKind(secret) === "test-secret") ||
  (clerkKind(publishable) === "test-publishable" && clerkKind(secret) === "live-secret")
) {
  errors.push("Clerk publishable and secret keys are from different environments")
}

for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
  const value = String(merged[key] ?? "").trim()
  if (!value) continue
  const host = hostnameOf(value)
  if (!host) {
    errors.push(`${key} is not a valid URL`)
    continue
  }
  if (host === "postgres" || host === "localhost" || host === "127.0.0.1") {
    errors.push(`${key} must not be set for in-compose Postgres; entrypoints build it from POSTGRES_*`)
  }
}

const redisUrl = String(merged.REDIS_URL ?? "").trim()
if (redisUrl) {
  const host = hostnameOf(redisUrl)
  if (!host) {
    errors.push("REDIS_URL is not a valid URL")
  } else if (host === "redis" || host === "localhost" || host === "127.0.0.1") {
    errors.push("REDIS_URL must not be set for in-compose Redis; entrypoints build it from REDIS_PASSWORD")
  }
}

const mapsKey = String(merged.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "").trim()
if (!mapsKey) {
  console.warn("validate-dokploy-env: warning: NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is empty. Surveys will show no map.")
} else if (!/^AIza[\w-]{35}$/.test(mapsKey)) {
  errors.push("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is not a Google API key")
}

const monitoring = String(merged.COMPOSE_PROFILES ?? "")
  .split(",")
  .some((profile) => profile.trim() === "monitoring")
const grafanaPassword = String(merged.GRAFANA_ADMIN_PASSWORD ?? "").trim()
if (monitoring && (grafanaPassword.length < 16 || PLACEHOLDER.test(grafanaPassword))) {
  errors.push("GRAFANA_ADMIN_PASSWORD needs at least 16 characters when the monitoring profile is on")
}

if (errors.length > 0) {
  console.error("validate-dokploy-env: production environment is not deployable")
  for (const error of errors) {
    console.error(`  - ${error}`)
  }
  process.exit(1)
}

console.log("validate-dokploy-env: required production variables are present")
