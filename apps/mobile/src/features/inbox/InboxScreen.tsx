import { AppHeader, Button, Screen, SkeletonList, StatusView, TAB_EDGES } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { usePullRefresh } from "@/lib/hooks/use-pull-refresh"
import { getApiErrorMessage } from "@/services/api/client"
import { colors, spacing } from "@/theme"
import { useState } from "react"
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from "react-native"
import { NotificationRow } from "./NotificationRow"
import { useNotificationActions, useNotifications, useUnreadNotificationCount } from "./use-notifications"

/** Survey events from the server: submissions, approvals, corrections and assignments. */
export function InboxScreen({ onBack }: { onBack?: () => void }) {
  const { t } = useI18n()
  const [read, setRead] = useState<"all" | "unread" | "read">("all")
  const query = useNotifications(read)
  const unread = useUnreadNotificationCount()
  const { markAllRead } = useNotificationActions()
  const pull = usePullRefresh(query.refetch)
  const items = query.data?.pages.flatMap((page) => page.items) ?? []
  return (
    <Screen padded={false} edges={onBack ? undefined : TAB_EDGES}>
      <AppHeader title={t("Inbox")} onBack={onBack} />
      <View style={styles.toolbar}>
        {(["all", "unread", "read"] as const).map((value) => (
          <Button
            key={value}
            title={t(value === "all" ? "All" : value === "unread" ? "Unread" : "Read")}
            variant={read === value ? "primary" : "secondary"}
            onPress={() => setRead(value)}
            style={styles.filter}
          />
        ))}
        <Button
          title={t("Mark all as read")}
          variant="secondary"
          disabled={!unread.data || markAllRead.isPending}
          onPress={() => markAllRead.mutate()}
          style={styles.filter}
        />
      </View>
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
  toolbar: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, padding: spacing.md },
  filter: { minHeight: 36 },
  divider: { height: 1, backgroundColor: colors.border },
  more: { marginVertical: spacing.lg },
})
