import { WithProfile } from "@/features/auth/session/WithProfile"
import { colors } from "@/theme"
import { Stack } from "expo-router"

export default function SettingsLayout() {
  return (
    <WithProfile permission="settings:manage">
      {() => <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />}
    </WithProfile>
  )
}
