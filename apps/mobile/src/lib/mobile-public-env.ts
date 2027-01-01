/**
 * Pure mobile public-env validation. No Expo / React Native imports.
 * The only copy of the rules: app.config.ts, the EAS preflight and the running app all use it.
 *
 * Never log or return credential values in diagnostic messages.
 */

// Explicit .ts: Node loads this file directly for app.config.ts and the EAS preflight.
import { isLoopbackOrEmulatorHost, type AppBuildEnv } from "./api-base-url.ts"

export type { AppBuildEnv }

export const PRODUCTION_API_HOST = "api.survey.ringerlabs.com"
export const PRODUCTION_CLERK_FRONTEND_API = "clerk.survey.ringerlabs.com"

export type MobileConfigDiagnosticCode =
  | "CFG_CLERK_MISSING"
  | "CFG_CLERK_PLACEHOLDER"
  | "CFG_CLERK_MALFORMED"
  | "CFG_CLERK_ENV_MISMATCH"
  | "CFG_API_MISSING"
  | "CFG_API_INVALID"
  | "CFG_API_INSECURE"
  | "CFG_API_ENV_MISMATCH"
  | "CFG_ENV_PROFILE_MISMATCH"
  | "CFG_MAPS_INVALID"

export type ClerkKeyKind = "pk_test" | "pk_live" | "other" | "missing"

export type MobilePublicEnvInput = {
  appEnv: AppBuildEnv
  apiUrl?: string | undefined
  clerkPublishableKey?: string | undefined
}

export type MobilePublicEnvSuccess = {
  ok: true
  appEnv: AppBuildEnv
  apiUrl: string
  clerkPublishableKey: string
  clerkKind: Exclude<ClerkKeyKind, "missing" | "other">
  clerkFrontendApi: string
}

export type MobilePublicEnvFailure = {
  ok: false
  code: MobileConfigDiagnosticCode
  message: string
}

export type MobilePublicEnvResult = MobilePublicEnvSuccess | MobilePublicEnvFailure

const PLACEHOLDER_PATTERN = /REPLACE_ME|CHANGE_ME|YOUR_|placeholder|pk_test_ci|pk_live_ci/i

function trim(value: string | undefined): string {
  return value?.trim() ?? ""
}

export function envPresence(value: string | undefined): "SET" | "EMPTY" | "UNSET" {
  if (value === undefined) return "UNSET"
  return trim(value) === "" ? "EMPTY" : "SET"
}

export function clerkKeyKind(value: string | undefined): ClerkKeyKind {
  const key = trim(value)
  if (!key) return "missing"
  if (key.startsWith("pk_live_")) return "pk_live"
  if (key.startsWith("pk_test_")) return "pk_test"
  return "other"
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

/**
 * Strict base64 to ASCII. Written out because Buffer, Node atob and Hermes atob disagree on padding and stray
 * characters, and a key must never pass the build and then fail on the phone. Clerk omits the "=" padding.
 */
function decodeBase64(value: string): string | null {
  const body = value.replace(/={1,2}$/, "")
  if (!body || body.length % 4 === 1) return null
  let decoded = ""
  let bits = 0
  let bitCount = 0
  for (const char of body) {
    const index = BASE64_ALPHABET.indexOf(char)
    if (index < 0) return null
    bits = ((bits << 6) | index) & 0xffff
    bitCount += 6
    if (bitCount >= 8) {
      bitCount -= 8
      decoded += String.fromCharCode((bits >> bitCount) & 0xff)
    }
  }
  return decoded
}

function isPlaceholderClerkKey(key: string): boolean {
  return PLACEHOLDER_PATTERN.test(key)
}

function isHostname(value: string): boolean {
  return /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(value)
}

export function decodeClerkPublishableKey(
  raw: string | undefined
):
  | { kind: "pk_test" | "pk_live"; frontendApi: string }
  | { error: "CFG_CLERK_MISSING" | "CFG_CLERK_PLACEHOLDER" | "CFG_CLERK_MALFORMED" } {
  const key = trim(raw)
  if (!key) {
    return { error: "CFG_CLERK_MISSING" }
  }
  if (isPlaceholderClerkKey(key)) {
    return { error: "CFG_CLERK_PLACEHOLDER" }
  }

  const kind = key.startsWith("pk_live_") ? "pk_live" : key.startsWith("pk_test_") ? "pk_test" : null
  if (!kind) {
    return { error: "CFG_CLERK_MALFORMED" }
  }

  const payload = key.slice(kind === "pk_live" ? "pk_live_".length : "pk_test_".length)
  if (!payload) {
    return { error: "CFG_CLERK_MALFORMED" }
  }

  const decoded = decodeBase64(payload)
  if (!decoded || !decoded.endsWith("$")) {
    return { error: "CFG_CLERK_MALFORMED" }
  }

  const frontendApi = decoded.slice(0, -1).toLowerCase()
  if (!frontendApi || !isHostname(frontendApi)) {
    return { error: "CFG_CLERK_MALFORMED" }
  }

  return { kind, frontendApi }
}

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw)
  } catch {
    return null
  }
}

function fail(code: MobileConfigDiagnosticCode, message: string): MobilePublicEnvFailure {
  return { ok: false, code, message }
}

function requiresProductionClerk(appEnv: AppBuildEnv, apiHost: string | null): boolean {
  return appEnv === "production" || apiHost === PRODUCTION_API_HOST
}

/**
 * Validate public mobile configuration for the given app environment.
 *
 * An empty Clerk key is always CFG_CLERK_MISSING, in development too, so the app shows the setup screen.
 */
export function validateMobilePublicEnv(input: MobilePublicEnvInput): MobilePublicEnvResult {
  const appEnv = input.appEnv
  const apiUrl = trim(input.apiUrl).replace(/\/$/, "")
  const clerkPublishableKey = trim(input.clerkPublishableKey)
  const release = appEnv === "preview" || appEnv === "production"

  if (release && !apiUrl) {
    return fail("CFG_API_MISSING", `EXPO_PUBLIC_API_URL is required for ${appEnv} builds.`)
  }

  let apiHost: string | null = null
  if (apiUrl) {
    const parsed = parseUrl(apiUrl)
    if (!parsed) {
      return fail("CFG_API_INVALID", `EXPO_PUBLIC_API_URL is not a valid URL for ${appEnv}.`)
    }
    apiHost = parsed.hostname.toLowerCase()
    if (release) {
      if (parsed.protocol !== "https:" || isLoopbackOrEmulatorHost(apiHost)) {
        return fail(
          "CFG_API_INSECURE",
          `${appEnv} builds require an HTTPS EXPO_PUBLIC_API_URL and reject localhost or emulator hosts.`
        )
      }
    }
    if (appEnv === "production" && apiHost !== PRODUCTION_API_HOST) {
      return fail("CFG_API_ENV_MISMATCH", "Production builds must use the production Nest API host.")
    }
  }

  const decoded = decodeClerkPublishableKey(clerkPublishableKey)
  if ("error" in decoded) {
    const messages = {
      CFG_CLERK_MISSING: "EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is missing.",
      CFG_CLERK_PLACEHOLDER: "EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is a placeholder.",
      CFG_CLERK_MALFORMED: "EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is malformed.",
    }
    return fail(decoded.error, messages[decoded.error])
  }

  if (requiresProductionClerk(appEnv, apiHost)) {
    if (decoded.kind !== "pk_live" || decoded.frontendApi !== PRODUCTION_CLERK_FRONTEND_API) {
      return fail("CFG_CLERK_ENV_MISMATCH", "Production Nest API requires the production Clerk instance.")
    }
  }

  return {
    ok: true,
    appEnv,
    apiUrl,
    clerkPublishableKey,
    clerkKind: decoded.kind,
    clerkFrontendApi: decoded.frontendApi,
  }
}

/** The maps keys a platform build uses. The variable without a suffix is the fallback for both platforms. */
export function resolveMapsKeys(env: Record<string, string | undefined>): { android: string; ios: string } {
  const shared = trim(env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY)
  return {
    android: trim(env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY) || shared,
    ios: trim(env.EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY) || shared,
  }
}

/**
 * A maps key is optional: without one the app hides the preview. A value that cannot be a Google key is a mistake,
 * and the phone would show an empty grey map.
 */
export function validateMapsKeys(keys: { android: string; ios: string }): MobilePublicEnvFailure | { ok: true } {
  for (const [platform, key] of Object.entries(keys)) {
    if (key && !/^AIza[\w-]{35}$/.test(key)) {
      return fail("CFG_MAPS_INVALID", `The Google Maps key for ${platform} is not a Google API key.`)
    }
  }
  return { ok: true }
}

export function assertEasProfileEnvironment(input: {
  profile: string
  environment: string | undefined
}): MobilePublicEnvFailure | { ok: true } {
  const profile = input.profile.trim().toLowerCase()
  const environment = input.environment?.trim().toLowerCase() ?? ""
  if (profile !== "development" && profile !== "preview" && profile !== "production") {
    return fail("CFG_ENV_PROFILE_MISMATCH", "Unknown EAS build profile.")
  }
  if (environment !== profile) {
    return fail("CFG_ENV_PROFILE_MISMATCH", `EAS profile "${profile}" must use environment "${profile}".`)
  }
  return { ok: true }
}
