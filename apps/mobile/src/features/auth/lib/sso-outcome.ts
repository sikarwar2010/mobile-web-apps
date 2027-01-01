import { incompleteAuthMessage } from "./clerk-auth-copy.ts"

type Verification = { status?: string | null; error?: { code?: string; message?: string; longMessage?: string } | null }

export type SsoAttempt = {
  createdSessionId?: string | null
  signIn?: { status?: string | null; createdSessionId?: string | null; firstFactorVerification?: Verification | null }
  signUp?: { status?: string | null; createdSessionId?: string | null }
}

export type SsoOutcome =
  | { kind: "session"; sessionId: string }
  | { kind: "verify"; reason: "device_trust" | "second_factor" }
  | { kind: "cancelled" }
  /** `cause` is a Clerk error object for the shared error copy. */
  | { kind: "error"; message: string; cause?: unknown }

/** What a finished Google round trip means. Clerk reports a refused Google login on the sign-in, not as an exception. */
export function resolveSsoOutcome({ createdSessionId, signIn, signUp }: SsoAttempt): SsoOutcome {
  // A new device is verified first, even when Clerk already names a session.
  if (signIn?.status === "needs_client_trust") return { kind: "verify", reason: "device_trust" }

  const sessionId =
    createdSessionId?.trim() || signIn?.createdSessionId?.trim() || signUp?.createdSessionId?.trim() || null
  if (sessionId) return { kind: "session", sessionId }

  if (signIn?.status === "needs_second_factor") return { kind: "verify", reason: "second_factor" }

  const verification = signIn?.firstFactorVerification
  // "transferable" means Google is confirmed but has no account yet, so the sign-up decides.
  if (verification?.status === "transferable") {
    return { kind: "error", message: incompleteAuthMessage("sign_up", signUp?.status) }
  }
  const code = verification?.error?.code
  if (code === "oauth_access_denied" || code === "access_denied") return { kind: "cancelled" }
  if (verification?.error) {
    return {
      kind: "error",
      message: "We could not complete Google sign-in. Please try again.",
      cause: { clerkError: true, code: code ?? "", message: "", ...verification.error },
    }
  }
  return { kind: "error", message: "Google sign-in did not complete a session. Try again, or use email and password." }
}
