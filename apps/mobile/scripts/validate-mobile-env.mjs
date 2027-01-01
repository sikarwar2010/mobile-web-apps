#!/usr/bin/env node
/**
 * Fail-closed mobile public-env preflight.
 *
 * Used by:
 * - EAS `eas-build-pre-install` (before dependency install / compile)
 * - local `pnpm eas:preflight -- --profile preview|production`
 *
 * Prints diagnostic codes and SET/EMPTY/UNSET plus key kind only.
 * Never prints credential values.
 */
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
  assertEasProfileEnvironment,
  clerkKeyKind,
  decodeClerkPublishableKey,
  envPresence,
  resolveMapsKeys,
  validateMapsKeys,
  validateMobilePublicEnv,
} from "../src/lib/mobile-public-env.ts"

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const MOBILE_ROOT = path.resolve(SCRIPT_DIR, "..")

function trim(value) {
  return String(value ?? "").trim()
}

function fail(code, message) {
  return { ok: false, code, message }
}

export function readEasProfileEnvironment(profile, mobileRoot = MOBILE_ROOT) {
  const easPath = path.join(mobileRoot, "eas.json")
  if (!existsSync(easPath)) {
    throw new Error("apps/mobile/eas.json is missing.")
  }
  const parsed = JSON.parse(readFileSync(easPath, "utf8"))
  return parsed?.build?.[profile]?.environment
}

export function resolveBuildProfile(argv = process.argv, env = process.env) {
  const profileFlagIndex = argv.indexOf("--profile")
  if (profileFlagIndex >= 0) {
    return trim(argv[profileFlagIndex + 1]).toLowerCase()
  }
  return trim(env.EAS_BUILD_PROFILE || env.APP_ENV).toLowerCase()
}

function reportFailure(code, message, env) {
  console.error(
    `${code}: ${message} api=${envPresence(env.EXPO_PUBLIC_API_URL)} clerk=${envPresence(env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY)} kind=${clerkKeyKind(env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY)}`,
  )
}

export function runMobileEnvPreflight({
  argv = process.argv,
  env = process.env,
  mobileRoot = MOBILE_ROOT,
} = {}) {
  const profile = resolveBuildProfile(argv, env)
  if (!profile) {
    return fail("CFG_ENV_PROFILE_MISMATCH", "EAS build profile is missing. Pass --profile or set EAS_BUILD_PROFILE.")
  }

  let environment
  try {
    environment = readEasProfileEnvironment(profile, mobileRoot)
  } catch (error) {
    return fail("CFG_ENV_PROFILE_MISMATCH", error instanceof Error ? error.message : "Unable to read eas.json.")
  }

  const profileCheck = assertEasProfileEnvironment({ profile, environment })
  if (!profileCheck.ok) return profileCheck

  // app.config.ts trusts APP_ENV, so a different value would stamp another environment's rules into the binary.
  const appEnv = trim(env.APP_ENV).toLowerCase()
  if (appEnv && appEnv !== profile) {
    return fail("CFG_ENV_PROFILE_MISMATCH", `APP_ENV must be "${profile}" for this profile.`)
  }

  if (profile === "development") {
    const key = trim(env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY)
    if (!key) {
      return fail("CFG_CLERK_MISSING", "EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is missing.")
    }
    const decoded = decodeClerkPublishableKey(key)
    if (decoded.error) {
      return fail(decoded.error, "EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is invalid.")
    }
    return { ok: true, profile, environment }
  }

  const validated = validateMobilePublicEnv({
    appEnv: profile,
    apiUrl: env.EXPO_PUBLIC_API_URL,
    clerkPublishableKey: env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY,
  })
  if (!validated.ok) return validated
  const maps = validateMapsKeys(resolveMapsKeys(env))
  if (!maps.ok) return maps
  return { ok: true, profile, environment }
}

function main() {
  const result = runMobileEnvPreflight()
  if (!result.ok) {
    reportFailure(result.code, result.message, process.env)
    process.exit(1)
  }
  console.log(
    `Mobile env preflight passed for profile=${result.profile} environment=${result.environment} api=${envPresence(process.env.EXPO_PUBLIC_API_URL)} clerk=${envPresence(process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY)} kind=${clerkKeyKind(process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY)}`,
  )
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  main()
}
