import { InboxScreen } from "@/features/inbox/InboxScreen"
import { useRouter } from "expo-router"

export default function InboxRoute() {
  const router = useRouter()
  return <InboxScreen onBack={() => router.back()} />
}
