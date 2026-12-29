import { SessionGate } from "@/features/auth/session/SessionGate"
import { useAppSession } from "@/features/auth/session/AppSessionProvider"
import { SyncProvider } from "@/features/surveys/offline/SyncProvider"
import { colors } from "@/theme"
import { Redirect, Stack } from "expo-router"

export default function AppLayout() {
  const { state } = useAppSession()
  if (state.status === "signed_out") return <Redirect href="/(auth)/sign-in" />
  if (state.status === "booting" || state.status === "loading_profile" || state.status === "error") {
    return <SessionGate state={state} />
  }
  const stack = <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
  // Unsent work belongs to one account, so the queue restarts whenever the account changes.
  return state.status === "ready" ? (
    <SyncProvider key={state.profile.id} userId={state.profile.id}>
      {stack}
    </SyncProvider>
  ) : (
    stack
  )
}
