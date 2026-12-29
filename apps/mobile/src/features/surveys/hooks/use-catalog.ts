import { catalogLoadMessage, listActiveCatalogOptions, type CatalogOption } from "@/services/api/catalog"
import { withOfflineCopy } from "@/lib/storage/offline-copy"
import { useAuth } from "@clerk/expo"
import { queryOptions, useQueries, useQuery } from "@tanstack/react-query"

/** Every server catalog the survey form reads. All of them are downloaded up front for offline work. */
export const FORM_CATALOGS = [
  "OWNERSHIP_TYPE",
  "PROPERTY_USE",
  "PROPERTY_TYPE",
  "SITUATION",
  "ROAD_TYPE",
  "TAX_RATE_ZONE",
  "USAGE_FACTOR",
  "USAGE_TYPE",
  "CONSTRUCTION_TYPE",
] as const
export type FormCatalog = (typeof FORM_CATALOGS)[number]

function catalogQuery(owner: string, category: FormCatalog) {
  return queryOptions({
    queryKey: ["configuration", "entries", category, "ACTIVE"],
    queryFn: () => withOfflineCopy(owner, `catalog:${category}`, () => listActiveCatalogOptions(category)),
    enabled: Boolean(owner),
    staleTime: 30 * 60_000,
  })
}

export function useOfflineCatalogs(): void {
  const { userId } = useAuth()
  useQueries({ queries: FORM_CATALOGS.map((category) => catalogQuery(userId ?? "", category)) })
}

export function useCatalogOptions(category: FormCatalog) {
  const { userId } = useAuth()
  const query = useQuery(catalogQuery(userId ?? "", category))

  const options: CatalogOption[] = query.data ?? []
  return {
    options,
    loading: query.isPending,
    error: query.isError ? catalogLoadMessage(query.error) : null,
    empty: query.isSuccess && options.length === 0,
    retry: () => {
      void query.refetch()
    },
  }
}
