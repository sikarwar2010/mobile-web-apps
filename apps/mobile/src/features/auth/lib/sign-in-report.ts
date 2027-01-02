import { isGoogleDisabledError, isUnauthorizedNativeRedirectError } from "./clerk-auth-copy.ts"
import type { SsoOutcome } from "./sso-outcome.ts"

export type SignInReport = {
  platform: "android" | "ios" | "web"
  method: "google" | "session"
  outcome: "success" | "cancelled" | "not_enabled" | "failed"
  durationMs?: number
}

/** The API accepts up to two minutes. A longer wait means the app was in the background. */
const MAX_DURATION_MS = 120_000
const TIMEOUT_MS = 5_000

/** `not_enabled` means a Clerk setting blocks everybody: Google is off, or the app's return link is not allowlisted. */
export function googleFailureOutcome(error: unknown): SignInReport["outcome"] {
  return isGoogleDisabledError(error) || isUnauthorizedNativeRedirectError(error) ? "not_enabled" : "failed"
}

/** `null` while the sign-in still needs a code, because it has neither worked nor failed yet. */
export function googleOutcome(outcome: SsoOutcome): SignInReport["outcome"] | null {
  switch (outcome.kind) {
    case "session":
      return "success"
    case "verify":
      return null
    case "cancelled":
      return "cancelled"
    case "error":
      return outcome.cause ? googleFailureOutcome(outcome.cause) : "failed"
  }
}

/**
 * Tells the API how a sign-in went, for the monitoring dashboard. Google and Clerk talk to the app directly, so the
 * API cannot see a failed attempt by itself. Fixed words only: no account, token or error text is sent, and a report
 * that cannot be delivered is dropped.
 */
export async function sendSignInReport(
  baseUrl: string,
  report: SignInReport,
  send: (url: string, init: RequestInit) => Promise<unknown> = fetch
): Promise<void> {
  if (!baseUrl) return
  const { durationMs, ...words } = report
  const known = durationMs !== undefined && durationMs >= 0 && durationMs <= MAX_DURATION_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    await send(`${baseUrl}/auth/sign-in-events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...words, ...(known ? { durationMs: Math.round(durationMs) } : {}) }),
      signal: controller.signal,
    })
  } catch {
    // Monitoring must never get in the way of signing in.
  } finally {
    clearTimeout(timer)
  }
}
