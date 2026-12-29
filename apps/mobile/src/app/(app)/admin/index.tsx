import { AdminHome } from "@/features/admin/AdminHome"
import { WithProfile } from "@/features/auth/session/WithProfile"

export default function AdminHomeRoute() {
  return <WithProfile>{(profile) => <AdminHome profile={profile} />}</WithProfile>
}
