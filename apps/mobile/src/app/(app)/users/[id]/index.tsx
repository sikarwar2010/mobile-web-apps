import { UserDetailScreen } from "@/features/admin/UserDetailScreen"
import { WithProfile } from "@/features/auth/session/WithProfile"
import { useLocalSearchParams } from "expo-router"

export default function UserRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return (
    <WithProfile permission="user:view">
      {(profile) => <UserDetailScreen key={id} userId={id} profile={profile} />}
    </WithProfile>
  )
}
