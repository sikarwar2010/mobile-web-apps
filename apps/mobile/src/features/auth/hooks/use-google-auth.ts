import { useSSO } from "@clerk/expo"
import type { SignInResource } from "@clerk/expo/types"
import * as WebBrowser from "expo-web-browser"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  ENTER_DEVICE_TRUST_CODE_MESSAGE,
  EXPIRED_VERIFICATION_CODE_MESSAGE,
  GOOGLE_CANCELLED_MESSAGE,
} from "../lib/clerk-auth-copy"
import {
  extractClerkRetryAfterSeconds,
  getClerkErrorMessage,
  getGoogleAuthErrorMessage,
  incompleteAuthMessage,
} from "../lib/clerk-errors"
import { reportSignIn } from "../lib/report-sign-in"
import { googleFailureOutcome, googleOutcome } from "../lib/sign-in-report"
import { getNativeSsoRedirectUrl } from "../lib/native-sso-redirect"
import {
  findEmailCodeFactor,
  findPhoneCodeFactor,
  resolveClientTrustChannel,
  unsupportedClientTrustMessage,
  unsupportedSecondFactorMessage,
  type ClientTrustChannel,
  type SignInFactorLike,
} from "../lib/sign-in-factors"
import { markSsoNonceHandled, readSsoNonce, runSsoFlow } from "../lib/sso-flow"
import { resolveSsoOutcome } from "../lib/sso-outcome"
import { useWarmUpBrowser } from "./use-warm-up-browser"

WebBrowser.maybeCompleteAuthSession()

export type GoogleAuthStep = "idle" | "device_trust" | "second_factor"

type SetActiveFn = NonNullable<Awaited<ReturnType<ReturnType<typeof useSSO>["startSSOFlow"]>>["setActive"]>

function authLog(message: string): void {
  if (__DEV__) {
    console.log(`[AUTH] Google SSO: ${message}`)
  }
}

export function useGoogleAuth() {
  useWarmUpBrowser()

  const { startSSOFlow } = useSSO()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [resending, setResending] = useState(false)
  const [step, setStep] = useState<GoogleAuthStep>("idle")
  const [emailUsed, setEmailUsed] = useState("")
  const [trustChannel, setTrustChannel] = useState<ClientTrustChannel>("email_code")
  const [cooldownSeconds, setCooldownSeconds] = useState(0)
  const pendingSignInRef = useRef<SignInResource | null>(null)
  const setActiveRef = useRef<SetActiveFn | null>(null)
  const startedAtRef = useRef(0)

  useEffect(() => {
    if (cooldownSeconds <= 0) {
      return
    }
    const timer = setTimeout(() => {
      setCooldownSeconds((seconds) => Math.max(0, seconds - 1))
    }, 1000)
    return () => {
      clearTimeout(timer)
    }
  }, [cooldownSeconds])

  const applyRetryAfterFromError = useCallback((err: unknown) => {
    const seconds = extractClerkRetryAfterSeconds(err)
    if (seconds !== null) {
      setCooldownSeconds(seconds)
    }
  }, [])

  /** New device and two-step verification both continue with a code sent by email or SMS. */
  async function beginCodeStep(signIn: SignInResource, reason: "device_trust" | "second_factor"): Promise<void> {
    const factors = (signIn.supportedSecondFactors ?? []) as SignInFactorLike[]
    const channel = resolveClientTrustChannel(factors)
    if (!channel) {
      setError(
        reason === "device_trust" ? unsupportedClientTrustMessage(factors) : unsupportedSecondFactorMessage(factors)
      )
      return
    }

    if (channel === "email_code") {
      await signIn.prepareSecondFactor({ strategy: "email_code" })
    } else {
      await signIn.prepareSecondFactor({ strategy: "phone_code" })
    }

    pendingSignInRef.current = signIn
    setTrustChannel(channel)
    setEmailUsed(signIn.identifier?.trim() || "")
    setStep(reason)
    setError(null)
  }

  const signInWithGoogle = () => runSsoFlow(startGoogle)

  async function startGoogle() {
    startedAtRef.current = Date.now()
    setError(null)
    setLoading(true)
    try {
      const redirectUrl = getNativeSsoRedirectUrl()

      authLog(`startSSOFlow redirectUrl=${redirectUrl}`)

      const { createdSessionId, setActive, signIn, signUp, authSessionResult } = await startSSOFlow({
        strategy: "oauth_google",
        redirectUrl,
      })

      const browserType = authSessionResult && "type" in authSessionResult ? String(authSessionResult.type) : "unknown"
      authLog(
        `browser=${browserType} createdSessionId=${createdSessionId ? "yes" : "no"} signIn=${signIn?.status ?? "none"} signUp=${signUp?.status ?? "none"}`
      )

      if (authSessionResult?.type !== "success") {
        reportSignIn({ method: "google", outcome: "cancelled" })
        // On Android the callback link can still arrive after this. `sso-callback` then finishes the sign-in.
        setError(
          authSessionResult ? GOOGLE_CANCELLED_MESSAGE : "Sign-in is still starting. Wait a moment and try again."
        )
        return
      }
      markSsoNonceHandled(readSsoNonce(authSessionResult.url))

      const outcome = resolveSsoOutcome({ createdSessionId, signIn, signUp })
      const reported = googleOutcome(outcome)
      if (reported) reportSignIn({ method: "google", outcome: reported, durationMs: Date.now() - startedAtRef.current })
      if (outcome.kind === "session" && setActive) {
        // Root AppSessionProvider owns profile load and navigation. Navigating here would flash the login screen.
        await setActive({ session: outcome.sessionId })
        authLog("setActive complete")
      } else if (outcome.kind === "verify" && signIn) {
        // No session until the code is accepted.
        setActiveRef.current = setActive ?? null
        await beginCodeStep(signIn, outcome.reason)
      } else if (outcome.kind === "cancelled") {
        setError(GOOGLE_CANCELLED_MESSAGE)
      } else if (outcome.kind === "error") {
        setError(outcome.cause ? getGoogleAuthErrorMessage(outcome.cause) : outcome.message)
      } else {
        setError("Google sign-in did not complete a session. Try again, or use email and password.")
      }
    } catch (err) {
      reportSignIn({ method: "google", outcome: googleFailureOutcome(err) })
      setError(getGoogleAuthErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  async function submitCode(code: string) {
    const signIn = pendingSignInRef.current
    const setActive = setActiveRef.current
    if (!signIn || step === "idle") {
      return
    }
    if (!code.trim()) {
      setError(ENTER_DEVICE_TRUST_CODE_MESSAGE)
      return
    }

    setError(null)
    setLoading(true)
    try {
      if (signIn.secondFactorVerification.status === "expired") {
        setError(EXPIRED_VERIFICATION_CODE_MESSAGE)
        return
      }

      const strategy = trustChannel === "phone_code" ? "phone_code" : "email_code"
      const result = await signIn.attemptSecondFactor({
        strategy,
        code: code.trim(),
      })

      if (result.status === "complete" && result.createdSessionId && setActive) {
        await setActive({ session: result.createdSessionId })
        pendingSignInRef.current = null
        setActiveRef.current = null
        setStep("idle")
        reportSignIn({ method: "google", outcome: "success", durationMs: Date.now() - startedAtRef.current })
        authLog("code step setActive complete")
        return
      }

      setError(incompleteAuthMessage("sign_in", result.status))
    } catch (err) {
      setError(getClerkErrorMessage(err, "Verification failed"))
    } finally {
      setLoading(false)
    }
  }

  async function resendCode() {
    const signIn = pendingSignInRef.current
    if (!signIn || step === "idle" || cooldownSeconds > 0 || resending || loading) {
      return
    }

    setError(null)
    setResending(true)
    try {
      const factors = (signIn.supportedSecondFactors ?? []) as SignInFactorLike[]
      if (trustChannel === "phone_code" && findPhoneCodeFactor(factors)) {
        await signIn.prepareSecondFactor({ strategy: "phone_code" })
        return
      }
      if (findEmailCodeFactor(factors)) {
        await signIn.prepareSecondFactor({ strategy: "email_code" })
        return
      }
      setError("Could not resend the verification code. Try signing in again.")
    } catch (err) {
      setError(getClerkErrorMessage(err, "Could not resend verification code"))
      applyRetryAfterFromError(err)
    } finally {
      setResending(false)
    }
  }

  function cancelCode() {
    pendingSignInRef.current = null
    setActiveRef.current = null
    setStep("idle")
    setEmailUsed("")
    setTrustChannel("email_code")
    setCooldownSeconds(0)
    setError(null)
  }

  return {
    error,
    loading,
    resending,
    cooldownSeconds,
    step,
    emailUsed,
    trustChannel,
    signInWithGoogle,
    submitCode,
    resendCode,
    cancelCode,
    setError,
  }
}
