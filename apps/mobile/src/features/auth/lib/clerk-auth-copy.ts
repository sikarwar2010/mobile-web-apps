export const DEVICE_MUST_BE_VERIFIED_MESSAGE = "This device must be verified before you can continue."

export const ENTER_DEVICE_TRUST_CODE_MESSAGE = "Enter the verification code sent to your email."

/** One sentence pair in one string, so that the Hindi text is found for it. */
export const DEVICE_TRUST_STEP_MESSAGE =
  "This device must be verified before you can continue. Enter the verification code sent to your email."

export const GOOGLE_CANCELLED_MESSAGE = "Google sign-in cancelled."

export const PASSWORD_TOO_SHORT_MESSAGE = "Password is too short. Use at least 8 characters."

export const INVALID_VERIFICATION_CODE_MESSAGE = "Invalid verification code. Please try again."

export const EXPIRED_VERIFICATION_CODE_MESSAGE = "Verification code expired. Request a new code."

export const UNAUTHORIZED_NATIVE_REDIRECT_MESSAGE =
  "Google sign-in is not fully configured for this app build. Ask an administrator to allowlist the exact SSO redirect URI surveyapp://sso-callback in the Clerk Dashboard (Native applications → Allowlist for mobile SSO redirect) for the same Clerk instance as this build."

const PASSWORD_UNAVAILABLE_GOOGLE_MESSAGE =
  "Password authentication is not available for this account. Try signing in with Google."

const CODE_MESSAGES: Record<string, string> = {
  form_identifier_not_found: "Invalid email or password.",
  form_password_incorrect: "Invalid email or password.",
  form_identifier_exists: "An account with this email already exists. Sign in instead.",
  form_password_pwned: "This password appears in a data breach. Choose a different password.",
  form_password_length_too_short: PASSWORD_TOO_SHORT_MESSAGE,
  form_code_incorrect: INVALID_VERIFICATION_CODE_MESSAGE,
  form_password_validation_failed: "That password does not meet security requirements. Try a stronger password.",
  verification_expired: EXPIRED_VERIFICATION_CODE_MESSAGE,
  verification_failed: "Verification failed. Request a new code and try again.",
  session_exists: "You are already signed in on this device.",
  captcha_invalid: "Bot protection blocked this request. Ask an admin to check Clerk captcha settings for mobile.",
  captcha_missing_token:
    "Bot protection blocked this request. Ask an admin to check Clerk captcha settings for mobile.",
  strategy_for_user_invalid: PASSWORD_UNAVAILABLE_GOOGLE_MESSAGE,
  resource_missmatch: UNAUTHORIZED_NATIVE_REDIRECT_MESSAGE,
  redirect_uri_mismatch: UNAUTHORIZED_NATIVE_REDIRECT_MESSAGE,
}

const EXISTING_ACCOUNT_CLERK_CODE = "form_identifier_exists"

export function messageForClerkCode(code: string | undefined): string | null {
  if (!code) {
    return null
  }
  return CODE_MESSAGES[code] ?? null
}

/** Same identity key as API `normalizeEmail`: trim, then lowercase. */
export function normalizeAuthEmail(email: string): string {
  return email.trim().toLowerCase()
}

function clerkErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) {
    return null
  }
  if ("errors" in error && Array.isArray(error.errors)) {
    const first = error.errors[0]
    if (typeof first === "object" && first !== null && "code" in first && typeof first.code === "string") {
      return first.code
    }
  }
  if ("code" in error && typeof error.code === "string") {
    return error.code
  }
  return null
}

/** True only for Clerk's duplicate-identifier signup rejection. */
export function isExistingAccountClerkError(error: unknown): boolean {
  if (clerkErrorCode(error) === EXISTING_ACCOUNT_CLERK_CODE) {
    return true
  }
  if (typeof error === "object" && error !== null && "cause" in error) {
    const cause = error.cause
    if (cause !== undefined && cause !== error) {
      return isExistingAccountClerkError(cause)
    }
  }
  return false
}

/** True when Clerk rejected the native SSO redirect URI as unauthorized. */
export function isUnauthorizedNativeRedirectMessage(message: string | undefined): boolean {
  if (!message) {
    return false
  }
  const lower = message.toLowerCase()
  return (
    lower.includes("authorized redirect") ||
    lower.includes("redirect uri") ||
    lower.includes("redirect url") ||
    (lower.includes("redirect") && lower.includes("does not match"))
  )
}

export function incompleteAuthMessage(kind: "sign_in" | "sign_up", status: string | null | undefined): string {
  const normalized = status?.trim() || "unknown"
  if (kind === "sign_in") {
    if (normalized === "needs_second_factor") {
      return "Additional verification is required. Enter the code we sent to your email."
    }
    if (normalized === "needs_first_factor") {
      return "Additional verification is required to complete sign-in."
    }
    if (normalized === "needs_client_trust") {
      return DEVICE_TRUST_STEP_MESSAGE
    }
    return "Sign-in could not be completed. Try again, or finish verification on the web admin."
  }
  if (normalized === "missing_requirements") {
    return "Sign-up is missing required fields. Complete your profile on the web, then sign in here."
  }
  return "Verification could not be completed. Request a new code or contact support."
}

/**
 * Seconds until Clerk allows another verification send.
 * Uses `retryAfter` from ClerkAPIResponseError (or the future-API error's cause). Never invents a default.
 */
export function extractClerkRetryAfterSeconds(error: unknown): number | null {
  if (typeof error === "object" && error !== null && "retryAfter" in error) {
    const retryAfter = (error as { retryAfter?: unknown }).retryAfter
    if (typeof retryAfter === "number" && Number.isFinite(retryAfter) && retryAfter > 0) {
      return Math.ceil(retryAfter)
    }
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "cause" in error &&
    (error as { cause?: unknown }).cause !== undefined
  ) {
    return extractClerkRetryAfterSeconds((error as { cause: unknown }).cause)
  }
  return null
}

/** Clerk refused the app's return link because the instance does not allowlist it. */
export function isUnauthorizedNativeRedirectError(error: unknown): boolean {
  const code = clerkErrorCode(error)
  if (code === "resource_missmatch" || code === "redirect_uri_mismatch") return true
  if (typeof error !== "object" || error === null || !("errors" in error) || !Array.isArray(error.errors)) return false
  const first = error.errors[0] as { message?: string; longMessage?: string } | undefined
  return isUnauthorizedNativeRedirectMessage(first?.longMessage) || isUnauthorizedNativeRedirectMessage(first?.message)
}

/** Clerk rejects `oauth_google` itself when the provider is switched off in that instance. */
export function isGoogleDisabledError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("errors" in error) || !Array.isArray(error.errors)) return false
  const first = error.errors[0] as { message?: string; longMessage?: string } | undefined
  const text = `${first?.message} ${first?.longMessage}`
  return text.includes("oauth_google") && text.includes("strategy")
}
