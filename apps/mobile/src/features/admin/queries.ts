import { FORM_CATALOGS_KEY } from "@/features/surveys/hooks/use-catalog"
import { withOfflineCopy } from "@/lib/storage/offline-copy"
import {
  getAreaKpis,
  getDashboardSummary,
  getGeographyTree,
  getUser,
  getUserStats,
  getWardReport,
  listCategories,
  listCategoryEntries,
  listGeographyWards,
  listRoles,
  listUsers,
} from "@/services/api/admin"
import { useAuth } from "@clerk/expo"
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query"
import { useCallback } from "react"

/** Admin data is keyed by the signed-in user, like every other user-owned query. */
function useAdminQuery<T>(name: readonly unknown[], load: () => Promise<T>, enabled = true) {
  const { userId } = useAuth()
  const owner = userId ?? ""
  return useQuery({
    queryKey: ["admin", owner, ...name],
    queryFn: () => withOfflineCopy(owner, `admin:${JSON.stringify(name)}`, load),
    enabled: enabled && Boolean(owner),
    staleTime: 30_000,
  })
}

export function useInvalidateAdmin() {
  const queryClient = useQueryClient()
  return useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["admin"] })
    void queryClient.invalidateQueries({ queryKey: FORM_CATALOGS_KEY })
    // Survey forms read the same wards, PIN codes and catalogs.
    void queryClient.invalidateQueries({ queryKey: ["wards"] })
    void queryClient.invalidateQueries({ queryKey: ["ulb-pin-codes"] })
  }, [queryClient])
}

export const useDashboardSummary = () => useAdminQuery(["summary"], getDashboardSummary)
export const useUserStats = () => useAdminQuery(["user-stats"], getUserStats)
export const useUser = (id: string) => useAdminQuery(["user", id], () => getUser(id))
export const useRoles = () => useAdminQuery(["roles"], listRoles)
export const useGeography = () => useAdminQuery(["geography"], getGeographyTree)
export const useGeographyWards = (ulbId: string | null) =>
  useAdminQuery(["geography-wards", ulbId], () => listGeographyWards(ulbId ?? ""), Boolean(ulbId))
export const useCategories = () => useAdminQuery(["categories"], listCategories)
export const useCategoryEntries = (code: string) => useAdminQuery(["entries", code], () => listCategoryEntries(code))
export const useAreaKpis = (params: { districtId?: string; ulbId?: string }, enabled: boolean) =>
  useAdminQuery(["kpis", params], () => getAreaKpis(params), enabled)
export const useWardReport = (ulbId: string | null) =>
  useAdminQuery(["ward-report", ulbId], () => getWardReport(ulbId ?? ""), Boolean(ulbId))

export function useUsers(filter: { search?: string; roleName?: string; isActive?: boolean }) {
  const { userId } = useAuth()
  const owner = userId ?? ""
  return useInfiniteQuery({
    queryKey: ["admin", owner, "users", filter],
    queryFn: ({ pageParam, signal }) => listUsers({ ...filter, page: pageParam }, signal),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined),
    enabled: Boolean(owner),
    staleTime: 30_000,
  })
}

/** The approval queue. Counts come from this list too, so a badge never disagrees with the rows below it. */
export const useAccessRequests = () => useUsers({ roleName: "PENDING_APPROVAL", isActive: true })
