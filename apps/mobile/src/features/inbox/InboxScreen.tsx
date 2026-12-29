import { AppHeader, Screen, SkeletonList, StatusView, TAB_EDGES } from "@/components/ui"
import { usePullRefresh } from "@/lib/hooks/use-pull-refresh"
import { getApiErrorMessage } from "@/services/api/client"
import { colors, spacing } from "@/theme"
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from "react-native"
import { NotificationRow } from "./NotificationRow"
import { useNotifications } from "./use-notifications"

/** Survey events from the server: submissions, approvals, corrections and assignments. */
export function InboxScreen({ onBack }: { onBack?: () => void }) {
  const query = useNotifications()
  const pull = usePullRefresh(query.refetch)
  const items = query.data?.pages.flatMap((page) => page.items) ?? []
  return (
    <Screen padded={false} edges={onBack ? undefined : TAB_EDGES}>
      <AppHeader title="Inbox" onBack={onBack} />
      {query.isPending ? (
        <SkeletonList rows={6} />
      ) : query.isError && items.length === 0 ? (
        <StatusView
          variant="error"
          title="Could not load your inbox"
          description={getApiErrorMessage(query.error)}
          actionLabel="Try again"
          onAction={() => void query.refetch()}
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <NotificationRow item={item} />}
          ItemSeparatorComponent={Divider}
          contentContainerStyle={styles.list}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage()
          }}
          refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
          ListEmptyComponent={
            <StatusView
              variant="empty"
              title="Nothing here yet"
              description="Approvals, corrections and new assignments appear here."
            />
          }
          ListFooterComponent={
            query.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.more} /> : null
          }
        />
      )}
    </Screen>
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
