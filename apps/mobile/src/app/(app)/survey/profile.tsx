import { ProfileScreen } from "@/features/account/ProfileScreen"
import { WithProfile } from "@/features/auth/session/WithProfile"

export default function ProfileTab() {
  return <WithProfile>{(profile) => <ProfileScreen profile={profile} />}</WithProfile>
}
