import { useAppSession } from "@/features/auth/session/AppSessionProvider"
import { SessionGate } from "@/features/auth/session/SessionGate"
import { colors } from "@/theme"
import { Redirect, Stack } from "expo-router"

/** Mounted only while signed out: after sign-in the forms unmount and `/` owns the loading screen. */
export default function AuthLayout() {
  const { state } = useAppSession()
  if (state.status === "booting") return <SessionGate state={state} />
  if (state.status !== "signed_out") return <Redirect href="/" />
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
}
