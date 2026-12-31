import { withOfflineCopy } from "@/lib/storage/offline-copy"
import { getUnreadNotificationCount, listNotifications, markAllNotificationsRead } from "@/services/api/notifications"
import { useAuth } from "@clerk/expo"
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export function useNotifications(read: "all" | "unread" | "read" = "all") {
  const { userId } = useAuth()
  const owner = userId ?? ""
  return useInfiniteQuery({
    queryKey: ["notifications", owner, read],
    queryFn: ({ pageParam }) =>
      pageParam === 1 && read === "all"
        ? withOfflineCopy(owner, "notifications", () => listNotifications(1, 20, read))
        : listNotifications(pageParam, 20, read),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined),
    enabled: Boolean(owner),
    staleTime: 30_000,
  })
}

export function useUnreadNotificationCount() {
  const { userId } = useAuth()
  return useQuery({
    queryKey: ["notifications", userId ?? "", "unread-count"],
    queryFn: getUnreadNotificationCount,
    enabled: Boolean(userId),
    refetchInterval: 30_000,
  })
}

export function useNotificationActions() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["notifications"] })
  }
  return {
    markAllRead: useMutation({
      mutationFn: markAllNotificationsRead,
      onSuccess: invalidate,
    }),
  }
}
