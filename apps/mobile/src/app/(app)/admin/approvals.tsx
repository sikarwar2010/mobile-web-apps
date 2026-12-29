import { ApprovalsScreen } from "@/features/admin/ApprovalsScreen"
import { WithProfile } from "@/features/auth/session/WithProfile"
import { useLocalSearchParams } from "expo-router"

export default function ApprovalsRoute() {
  const { show } = useLocalSearchParams<{ show?: string }>()
  const initial = show === "surveys" ? "surveys" : "users"
  return <WithProfile>{(profile) => <ApprovalsScreen key={initial} profile={profile} initial={initial} />}</WithProfile>
}
