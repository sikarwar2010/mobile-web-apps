import { SkeletonList, StatusView, type IconName } from "@/components/ui"
import { usePullRefresh } from "@/lib/hooks/use-pull-refresh"
import { getApiErrorMessage } from "@/services/api/client"
import { colors, spacing } from "@/theme"
import type { ReactElement } from "react"
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from "react-native"

/** Loading, error, empty, refresh and paging for one flat list of rows. */
export function QueryList<T extends { id: string }>({
  items,
  query,
  empty,
  renderItem,
}: {
  items: readonly T[]
  query: {
    isPending: boolean
    isError: boolean
    error: unknown
    refetch: () => Promise<unknown>
    hasNextPage?: boolean
    isFetchingNextPage?: boolean
    fetchNextPage?: () => Promise<unknown>
  }
  empty: { title: string; description?: string; icon?: IconName }
  renderItem: (item: T) => ReactElement
}) {
  const pull = usePullRefresh(query.refetch)
  if (query.isPending) return <SkeletonList rows={6} />
  if (query.isError && items.length === 0) {
    return (
      <StatusView
        variant="error"
        title="Could not load this list"
        description={getApiErrorMessage(query.error)}
        actionLabel="Try again"
        onAction={() => void query.refetch()}
      />
    )
  }
  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => renderItem(item)}
      ItemSeparatorComponent={Divider}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      onEndReachedThreshold={0.4}
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage?.()
      }}
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
      ListEmptyComponent={<StatusView variant="empty" {...empty} />}
      ListFooterComponent={
        query.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.more} /> : null
      }
    />
  )
}

function Divider() {
  return <View style={styles.divider} />
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, backgroundColor: colors.surface },
  divider: { height: 1, backgroundColor: colors.border },
  more: { marginVertical: spacing.lg },
})
