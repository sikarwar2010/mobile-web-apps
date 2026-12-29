import { useCallback, useState } from "react"

/** Pull-to-refresh state for a user gesture only, so background refetches never move the list. */
export function usePullRefresh(refetch: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false)
  const onRefresh = useCallback(() => {
    setRefreshing(true)
    refetch()
      .catch(() => undefined)
      .finally(() => setRefreshing(false))
  }, [refetch])
  return { refreshing, onRefresh }
}
