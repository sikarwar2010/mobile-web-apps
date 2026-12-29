import { withOfflineCopy } from "@/lib/storage/offline-copy"
import { listNotifications } from "@/services/api/notifications"
import { useAuth } from "@clerk/expo"
import { useInfiniteQuery } from "@tanstack/react-query"

export function useNotifications() {
  const { userId } = useAuth()
  const owner = userId ?? ""
  return useInfiniteQuery({
    queryKey: ["notifications", owner],
    queryFn: ({ pageParam }) =>
      pageParam === 1
        ? withOfflineCopy(owner, "notifications", () => listNotifications(1))
        : listNotifications(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined),
    enabled: Boolean(owner),
    staleTime: 30_000,
  })
}
