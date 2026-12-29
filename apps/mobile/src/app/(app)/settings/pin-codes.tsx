import { PinCodesScreen } from "@/features/admin/catalog-screens"
import { useLocalSearchParams } from "expo-router"

export default function PinCodesRoute() {
  const { ulbId, name } = useLocalSearchParams<{ ulbId: string; name: string }>()
  return <PinCodesScreen ulbId={ulbId} name={name} />
}
