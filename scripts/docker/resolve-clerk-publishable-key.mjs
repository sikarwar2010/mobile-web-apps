#!/usr/bin/env node
/**
 * Resolve the Clerk publishable key for the API container.
 *
 * stdout = resolved key only (entrypoint captures it; never log this stream).
 * stderr = presence diagnostics: SET/EMPTY/UNSET and key kind. Never prints values.
 *
 * Rules:
 * - If CLERK_PUBLISHABLE_KEY is empty, copy NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY.
 * - If both are set they must match.
 * - NODE_ENV=production requires a pk_live_ key.
 *
 * Usage: CLERK_PUBLISHABLE_KEY="$(node resolve-clerk-publishable-key.mjs)"
 */

function trim(value) {
  return String(value ?? "").trim()
}

function presence(raw) {
  if (raw === undefined) return "UNSET"
  if (trim(raw) === "") return "EMPTY"
  return "SET"
}

function clerkKind(value) {
  const trimmed = trim(value)
  if (!trimmed) return "missing"
  if (trimmed.startsWith("pk_live_")) return "pk_live"
  if (trimmed.startsWith("pk_test_")) return "pk_test"
  return "other"
}

function fail(message) {
  console.error(`resolve-clerk-publishable-key: ${message}`)
  process.exit(1)
}

const nodeEnv = trim(process.env.NODE_ENV) || "development"
const apiRaw = process.env.CLERK_PUBLISHABLE_KEY
const nextRaw = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
const apiKey = trim(apiRaw)
const nextKey = trim(nextRaw)

console.error(
  `CLERK_PUBLISHABLE_KEY ${presence(apiRaw)} kind=${clerkKind(apiKey)}; ` +
    `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ${presence(nextRaw)} kind=${clerkKind(nextKey)}`
)

if (apiKey && nextKey && apiKey !== nextKey) {
  fail("CLERK_PUBLISHABLE_KEY and NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY must match")
}

const resolved = apiKey || nextKey
if (!resolved) {
  fail("CLERK_PUBLISHABLE_KEY is required (same pk_live_ value as NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY)")
}

if (/REPLACE_ME|CHANGE_ME/.test(resolved)) {
  fail("CLERK_PUBLISHABLE_KEY still contains a placeholder")
}

if (nodeEnv === "production" && !resolved.startsWith("pk_live_")) {
  fail("CLERK_PUBLISHABLE_KEY must be a pk_live_ production key")
}

process.stdout.write(resolved)
