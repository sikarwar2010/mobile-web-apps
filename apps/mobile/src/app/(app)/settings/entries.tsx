import { CatalogEntriesScreen } from "@/features/admin/catalog-screens"
import { useLocalSearchParams } from "expo-router"

export default function CatalogEntriesRoute() {
  const { code, name } = useLocalSearchParams<{ code: string; name: string }>()
  return <CatalogEntriesScreen code={code} title={name} />
}
