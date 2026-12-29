import { AssignRoleScreen } from "@/features/admin/AssignRoleScreen"
import { WithProfile } from "@/features/auth/session/WithProfile"
import { useLocalSearchParams } from "expo-router"

export default function UserRoleRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <WithProfile permission="role:assign">{() => <AssignRoleScreen userId={id} />}</WithProfile>
}
