import { useAuth } from "@clerk/expo"
import { useSignIn, useSignUp } from "@clerk/expo/legacy"
import { useEffect, useEffectEvent, useState } from "react"
import { getGoogleAuthErrorMessage } from "../lib/clerk-errors"
import { reportSignIn } from "../lib/report-sign-in"
import { googleOutcome } from "../lib/sign-in-report"
import { completeSsoNonce, ssoFlowSettled } from "../lib/sso-flow"
import { resolveSsoOutcome, type SsoOutcome } from "../lib/sso-outcome"

/** Time for Clerk's hooks to report the session that was just activated. */
const ACTIVATION_WAIT_MS = 8_000
const EXCHANGE_TIMEOUT_MS = 30_000

export type SsoCallbackResult =
  | { status: "working" }
  | { status: "signed_in" }
  /** Nothing to finish here: the sign-in screen already shows why. */
  | { status: "return" }
  | { status: "error"; message: string }

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Network request timed out")), ms)
  })
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer))
}

/** Finishes a Google sign-in from its deep link when the browser call could not. */
export function useSsoCallback(nonce: string | null): SsoCallbackResult {
  const { isLoaded: authLoaded, isSignedIn } = useAuth()
  const { isLoaded: signInLoaded, signIn, setActive } = useSignIn()
  const { isLoaded: signUpLoaded, signUp } = useSignUp()
  const ready = authLoaded && signInLoaded && signUpLoaded
  const [result, setResult] = useState<SsoCallbackResult>({ status: "working" })

  const exchange = useEffectEvent(async (rotatingTokenNonce: string): Promise<SsoOutcome> => {
    // Without an attempt in this app's own Clerk client the link is stale or was not meant for it.
    if (!signIn?.id || !signUp || !setActive) {
      return { kind: "error", message: "This sign-in link is no longer valid. Start again." }
    }
    await signIn.reload({ rotatingTokenNonce })
    if (signIn.firstFactorVerification.status === "transferable") await signUp.create({ transfer: true })
    const outcome = resolveSsoOutcome({ signIn, signUp })
    const reported = googleOutcome(outcome)
    if (reported) reportSignIn({ method: "google", outcome: reported })
    if (outcome.kind === "session") await setActive({ session: outcome.sessionId })
    return outcome
  })

  const finish = useEffectEvent(async (): Promise<SsoCallbackResult> => {
    await ssoFlowSettled()
    if (!nonce) return { status: "return" }
    const outcome = await completeSsoNonce(nonce, () => within(exchange(nonce), EXCHANGE_TIMEOUT_MS))
    switch (outcome.kind) {
      case "session":
        return { status: "working" }
      case "handled":
      case "cancelled":
        return { status: "return" }
      case "verify":
        return { status: "error", message: "One more verification step is needed. Continue with Google again." }
      default:
        return {
          status: "error",
          message: outcome.cause ? getGoogleAuthErrorMessage(outcome.cause) : outcome.message,
        }
    }
  })

  useEffect(() => {
    if (!ready || isSignedIn) return
    let current = true
    let timer: ReturnType<typeof setTimeout> | undefined
    finish()
      .catch((error: unknown): SsoCallbackResult => ({ status: "error", message: getGoogleAuthErrorMessage(error) }))
      .then((next) => {
        if (!current) return
        if (next.status === "working" || next.status === "return") {
          // A session activated by either path may still be on its way to Clerk's hooks.
          timer = setTimeout(
            () => setResult({ status: "return" }),
            next.status === "working" ? ACTIVATION_WAIT_MS : 400
          )
          return
        }
        setResult(next)
      })
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [ready, isSignedIn])

  return isSignedIn ? { status: "signed_in" } : result
}
