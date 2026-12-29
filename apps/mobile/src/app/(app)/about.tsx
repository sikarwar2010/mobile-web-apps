import { AboutScreen } from "@/features/account/AboutScreen"
import { useRouter } from "expo-router"

export default function AboutRoute() {
  const router = useRouter()
  return <AboutScreen onBack={() => router.back()} />
}
