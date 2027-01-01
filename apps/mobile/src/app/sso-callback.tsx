import { Screen, StatusView } from "@/components/ui"
import { useSsoCallback } from "@/features/auth/hooks/use-sso-callback"
import { Redirect, useLocalSearchParams, useRouter } from "expo-router"
import { useEffect } from "react"

/**
 * Landing route for Clerk Google SSO (`surveyapp://sso-callback`). It sits on top of the sign-in screen, which keeps
 * its message or its code step, so an unfinished sign-in goes back to that screen instead of opening a new one.
 */
export default function SsoCallbackScreen() {
  const router = useRouter()
  const { rotating_token_nonce: nonce } = useLocalSearchParams<{ rotating_token_nonce?: string }>()
  const result = useSsoCallback(typeof nonce === "string" ? nonce : null)
  const returning = result.status === "return" && router.canGoBack()

  useEffect(() => {
    if (returning) router.back()
  }, [returning, router])

  if (result.status === "signed_in" || (result.status === "return" && !returning)) return <Redirect href="/" />
  return (
    <Screen>
      {result.status === "error" ? (
        <StatusView
          variant="error"
          title="Google sign-in did not finish"
          description={result.message}
          actionLabel="Back to sign in"
          onAction={() => router.replace("/")}
        />
      ) : (
        <StatusView variant="loading" title="Finishing Google sign-in…" />
      )}
    </Screen>
  )
}
