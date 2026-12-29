import { Screen, StatusView } from "@/components/ui"
import { useAppSession } from "@/features/auth/session/AppSessionProvider"
import { Redirect } from "expo-router"

export default function DisabledScreen() {
  const { state, refresh, signOut } = useAppSession()
  if (state.status !== "disabled") return <Redirect href="/" />
  return (
    <Screen>
      <StatusView
        variant="disabled"
        title="Account not active"
        description={state.message}
        actionLabel="Check again"
        onAction={() => void refresh()}
        secondaryLabel="Sign out"
        onSecondary={() => void signOut()}
      />
    </Screen>
  )
}
