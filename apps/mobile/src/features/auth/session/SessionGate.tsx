import { Screen, StatusView } from "@/components/ui"
import { useAppSession, type AppSessionState } from "./AppSessionProvider"

/** Full screen shown while the profile loads, or when it could not be loaded. */
export function SessionGate({
  state,
}: {
  state: Extract<AppSessionState, { status: "booting" | "loading_profile" | "error" }>
}) {
  const { refresh, signOut } = useAppSession()
  return (
    <Screen>
      {state.status === "error" ? (
        <StatusView
          variant="error"
          title="Could not open your account"
          description={state.message}
          actionLabel="Try again"
          onAction={() => void refresh()}
          secondaryLabel="Sign out"
          onSecondary={() => void signOut()}
        />
      ) : (
        <StatusView
          variant="loading"
          title="Opening your account…"
          description={state.status === "loading_profile" ? state.message : undefined}
        />
      )}
    </Screen>
  )
}
