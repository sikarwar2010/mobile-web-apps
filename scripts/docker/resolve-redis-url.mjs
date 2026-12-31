#!/usr/bin/env node
/**
 * Resolve REDIS_URL for Docker entrypoints.
 *
 * Rules (stdout = connection string only; never log secrets):
 * - If REDIS_URL points at a non-compose host → use it (external Redis).
 * - Otherwise build from REDIS_PASSWORD with encodeURIComponent.
 *
 * Usage: REDIS_URL="$(node resolve-redis-url.mjs)"
 */
function hostnameOf(url) {
  try {
    return new URL(url).hostname
  } catch {
    return ""
  }
}

function fail(message) {
  console.error(`resolve-redis-url: ${message}`)
  process.exit(1)
}

const existing = process.env.REDIS_URL?.trim() || ""
const composeHost = (process.env.REDIS_HOST || "redis").trim() || "redis"
const port = (process.env.REDIS_PORT || "6379").trim() || "6379"

if (existing) {
  const host = hostnameOf(existing)
  if (host && host !== composeHost && host !== "localhost" && host !== "127.0.0.1") {
    process.stdout.write(existing)
    process.exit(0)
  }
}

const password = process.env.REDIS_PASSWORD ?? ""

if (!password) {
  fail(
    "REDIS_PASSWORD is required to build REDIS_URL for in-compose Redis (host `" +
      composeHost +
      "`). Set it in Dokploy Environment. Do not paste a conflicting REDIS_URL."
  )
}

if (password.includes("REPLACE_ME") || password.includes("CHANGE_ME")) {
  fail("REDIS_PASSWORD still contains a placeholder — set the real password before deploy.")
}

const url = `redis://:${encodeURIComponent(password)}@${composeHost}:${port}`
process.stdout.write(url)
