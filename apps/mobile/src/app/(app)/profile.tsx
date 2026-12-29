import { ProfileScreen } from "@/features/account/ProfileScreen"
import { WithProfile } from "@/features/auth/session/WithProfile"
import { useRouter } from "expo-router"

export default function ProfileRoute() {
  const router = useRouter()
  return <WithProfile>{(profile) => <ProfileScreen profile={profile} onBack={() => router.back()} />}</WithProfile>
}
