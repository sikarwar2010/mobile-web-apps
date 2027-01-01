import { catalogLoadMessage, listFormCatalogs, type CatalogOption, type FormCatalog } from "@/services/api/catalog"
import { withOfflineCopy } from "@/lib/storage/offline-copy"
import { useAuth } from "@clerk/expo"
import { queryOptions, useQuery } from "@tanstack/react-query"

export type { FormCatalog }

/** Invalidate this after an administrator changes a catalog. */
export const FORM_CATALOGS_KEY = ["configuration", "form-catalogs"] as const

/**
 * All survey form catalogs in one query. Every picker reads its part, so a form costs one request at most.
 * The lists are the same for every user and area. The cache is still cleared when the account changes.
 */
function formCatalogsQuery(owner: string) {
  return queryOptions({
    queryKey: FORM_CATALOGS_KEY,
    // No abort signal: a picker that closes must not cancel the download every other picker waits for.
    queryFn: () => withOfflineCopy(owner, "form-catalogs", listFormCatalogs),
    enabled: Boolean(owner),
    staleTime: 30 * 60_000,
    gcTime: 24 * 60 * 60_000,
  })
}

/** Downloads the catalogs up front for offline work. */
export function useOfflineCatalogs(): void {
  const { userId } = useAuth()
  useQuery(formCatalogsQuery(userId ?? ""))
}

export function useCatalogOptions(category: FormCatalog) {
  const { userId } = useAuth()
  const query = useQuery(formCatalogsQuery(userId ?? ""))

  const options: CatalogOption[] = query.data?.[category] ?? []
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
