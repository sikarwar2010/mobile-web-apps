import Constants from "expo-constants"
import * as Device from "expo-device"
import { Platform } from "react-native"
import {
  ApiUrlConfigurationError,
  resolveApiBaseUrl,
  rewriteAndroidEmulatorLoopback,
  type AppBuildEnv,
} from "./api-base-url"
import { envPresence, validateMobilePublicEnv, type MobileConfigDiagnosticCode } from "./mobile-public-env"

/**
 * Public client-safe config only. Never put secrets, Clerk secret keys,
 * database URLs, or AWS credentials here.
 *
 * Android emulator: host machine loopback is 10.0.2.2 (not localhost).
 * iOS simulator / Expo web: localhost reaches the host machine.
 * Physical device: prefer the Expo Metro host LAN IP on port 4000.
 *
 * Preview / production binaries must set EXPO_PUBLIC_API_URL to HTTPS.
 * Localhost / emulator defaults are development-only.
 */

export { ApiUrlConfigurationError, resolveApiBaseUrl, rewriteAndroidEmulatorLoopback, type AppBuildEnv }
export type { MobileConfigDiagnosticCode }

const API_PORT = 4000

function expoDevHost(): string | null {
  const hostUri =
    Constants.expoConfig?.hostUri ??
    Constants.manifest2?.extra?.expoGo?.debuggerHost ??
    (
      Constants as {
        manifest?: { debuggerHost?: string }
      }
    ).manifest?.debuggerHost

  if (!hostUri || typeof hostUri !== "string") {
    return null
  }

  const host = hostUri.split(":")[0]?.trim()
  if (!host || host === "localhost" || host === "127.0.0.1") {
    return null
  }

  return host
}

function defaultApiUrl(): string {
  if (Device.isDevice) {
    const lanHost = expoDevHost()
    if (lanHost) {
      return `http://${lanHost}:${API_PORT}`
    }
  }

  if (Platform.OS === "android") {
    return `http://10.0.2.2:${API_PORT}`
  }

  return `http://localhost:${API_PORT}`
}

type ExpoPublicExtra = {
  apiUrl?: unknown
  clerkPublishableKey?: unknown
  googleMapsAndroidApiKey?: unknown
  googleMapsIosApiKey?: unknown
}

function readExpoPublicExtra(): ExpoPublicExtra {
  const extra = Constants.expoConfig?.extra
  if (!extra || typeof extra !== "object") {
    return {}
  }
  const expoPublic = (extra as { expoPublic?: unknown }).expoPublic
  if (!expoPublic || typeof expoPublic !== "object") {
    return {}
  }
  return expoPublic as ExpoPublicExtra
}

function readPublicString(fromProcess: string | undefined, fromExtra: unknown): string {
  const envValue = fromProcess?.trim() ?? ""
  if (envValue.length > 0) {
    return envValue
  }
  return typeof fromExtra === "string" ? fromExtra.trim() : ""
}

/** App env stamped by eas.json / app.config (`extra.appEnv`). Fail closed to production rules when unknown. */
export function getAppEnv(): AppBuildEnv {
  const fromExtra = Constants.expoConfig?.extra?.appEnv
  if (fromExtra === "development" || fromExtra === "preview" || fromExtra === "production") {
    return fromExtra
  }
  // Metro / unset → development. Release binary without stamp → production (strictest).
  return __DEV__ ? "development" : "production"
}

function readResolvedPublicEnv(): { apiUrl: string; clerkPublishableKey: string } {
  const stamped = readExpoPublicExtra()
  return {
    apiUrl: readPublicString(process.env.EXPO_PUBLIC_API_URL, stamped.apiUrl),
    clerkPublishableKey: readPublicString(process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY, stamped.clerkPublishableKey),
  }
}

export function getMobileConfigIssue(): { code: MobileConfigDiagnosticCode; message: string } | null {
  const resolved = readResolvedPublicEnv()
  const result = validateMobilePublicEnv({
    appEnv: getAppEnv(),
    apiUrl: resolved.apiUrl,
    clerkPublishableKey: resolved.clerkPublishableKey,
  })
  if (result.ok) {
    return null
  }
  if (__DEV__) {
    console.error(
      `${result.code} api=${envPresence(resolved.apiUrl)} clerk=${envPresence(resolved.clerkPublishableKey)}`
    )
  }
  return { code: result.code, message: result.message }
}

export function getApiBaseUrl(): string {
  const stamped = readExpoPublicExtra()
  return resolveApiBaseUrl({
    appEnv: getAppEnv(),
    apiUrl: readPublicString(process.env.EXPO_PUBLIC_API_URL, stamped.apiUrl),
    platform: Platform.OS,
    isDevice: Device.isDevice,
    defaultUrl: defaultApiUrl(),
  })
}

export function getClerkPublishableKey(): string {
  const resolved = readResolvedPublicEnv()
  const result = validateMobilePublicEnv({
    appEnv: getAppEnv(),
    apiUrl: resolved.apiUrl,
    clerkPublishableKey: resolved.clerkPublishableKey,
  })
  return result.ok ? result.clerkPublishableKey : ""
}

/**
 * Public Maps SDK key of this platform. Empty when unset — never invent or commit a key. A key for the other platform
 * must not count: the native map is then not set up, and mounting it stops the app.
 */
export function getGoogleMapsApiKey(): string {
  const stamped = readExpoPublicExtra()
  const platformKey =
    Platform.OS === "ios"
      ? readPublicString(process.env.EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY, stamped.googleMapsIosApiKey)
      : Platform.OS === "android"
        ? readPublicString(process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY, stamped.googleMapsAndroidApiKey)
        : ""
  if (platformKey) return platformKey
  return readPublicString(process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY, "")
}

export function isLocalHttpApi(): boolean {
  try {
    const base = getApiBaseUrl()
    return base.length > 0 && base.startsWith("http://")
  } catch {
    return false
  }
}
