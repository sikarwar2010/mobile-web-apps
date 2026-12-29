import { AppHeader, ListRow, Pill, Screen, SearchField, SkeletonList, StatusView, TAB_EDGES } from "@/components/ui"
import { formatDateTime } from "@/lib/format-date"
import { usePullRefresh } from "@/lib/hooks/use-pull-refresh"
import { useI18n } from "@/lib/i18n"
import { getApiErrorMessage } from "@/services/api/client"
import { colors, spacing } from "@/theme"
import { useRouter } from "expo-router"
import { useState } from "react"
import { FlatList, RefreshControl, StyleSheet, View } from "react-native"
import { useFieldMetrics } from "../hooks/queries"

/** Surveyor performance in the supervisor's area. */
export function TeamScreen() {
  const { t } = useI18n()
  const router = useRouter()
  const metrics = useFieldMetrics("team")
  const pull = usePullRefresh(metrics.refetch)
  const [search, setSearch] = useState("")
  const needle = search.trim().toLowerCase()
  const surveyors = (metrics.data?.surveyors ?? []).filter((item) => item.fullName.toLowerCase().includes(needle))
  return (
    <Screen padded={false} edges={TAB_EDGES}>
      <AppHeader title="Surveyors" />
      <View style={styles.tools}>
        <SearchField value={search} onChangeText={setSearch} placeholder="Search surveyors" />
      </View>
      {metrics.isPending ? (
        <SkeletonList rows={6} />
      ) : metrics.isError ? (
        <StatusView
          variant="error"
          title="Could not load surveyors"
          description={getApiErrorMessage(metrics.error)}
          actionLabel="Try again"
          onAction={() => void metrics.refetch()}
        />
      ) : (
        <FlatList
          data={surveyors}
          keyExtractor={(item) => item.userId}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={Divider}
          refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
          ListEmptyComponent={
            <StatusView
              variant="empty"
              icon="groups"
              title={needle ? "No surveyors match your search" : "No surveyors are assigned in your area yet"}
            />
          }
          renderItem={({ item }) => {
            const active = item.lastActivityAt !== null && item.lastActivityAt >= (metrics.data?.todayStart ?? "")
            return (
              <ListRow
                title={item.fullName}
                subtitle={item.wards.length ? item.wards.join(", ") : t("No ward on record")}
                meta={[
                  t("Today: {created} created, {submitted} submitted", {
                    created: item.createdToday,
                    submitted: item.submittedToday,
                  }),
                  t("Drafts: {draft} · Under QC: {qc} · To correct: {fix} · Approved: {approved}", {
                    draft: item.totals.fieldDraft,
                    qc: item.totals.pendingQc,
                    fix: item.totals.returned + item.totals.rework,
                    approved: item.totals.approved,
                  }),
                  item.lastActivityAt
                    ? `${t("Last active")} ${formatDateTime(item.lastActivityAt)}`
                    : t("No activity yet"),
                ].join("\n")}
                right={active ? <Pill label={t("Active today")} tone="success" /> : undefined}
                onPress={() =>
                  router.push({ pathname: "/(app)/surveys", params: { surveyorId: item.userId, title: item.fullName } })
                }
              />
            )
          }}
        />
      )}
    </Screen>
  )
}

function Divider() {
  return <View style={styles.divider} />
}

const styles = StyleSheet.create({
  tools: { padding: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.surface },
  list: { flexGrow: 1, backgroundColor: colors.surface },
  divider: { height: 1, backgroundColor: colors.border },
})
