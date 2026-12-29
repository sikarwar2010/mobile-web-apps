import {
  AppHeader,
  ListGroup,
  ListRow,
  Notice,
  Screen,
  Section,
  SkeletonList,
  StatGrid,
  StatTile,
  TAB_EDGES,
} from "@/components/ui"
import type { ListFilterId } from "@/features/surveys/lib/list-filters"
import { usePullRefresh } from "@/lib/hooks/use-pull-refresh"
import { useI18n } from "@/lib/i18n"
import { getApiErrorMessage } from "@/services/api/client"
import { spacing } from "@/theme"
import { roleDisplayName, type AuthenticatedProfile } from "@/types/user"
import { useRouter } from "expo-router"
import { RefreshControl, ScrollView, StyleSheet } from "react-native"
import { useAccessRequests, useDashboardSummary, useUserStats } from "./queries"

export function AdminHome({ profile }: { profile: AuthenticatedProfile }) {
  const { t } = useI18n()
  const router = useRouter()
  const summary = useDashboardSummary()
  const users = useUserStats()
  const requests = useAccessRequests().data?.pages[0]?.meta.total
  const pull = usePullRefresh(() => Promise.all([summary.refetch(), users.refetch()]))
  const openList = (filter: ListFilterId) => router.push({ pathname: "/(app)/surveys", params: { filter } })
  const buckets = summary.data?.buckets
  return (
    <Screen padded={false} edges={TAB_EDGES}>
      <AppHeader title={profile.fullName} subtitle={t(roleDisplayName("ADMIN"))} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
      >
        <Section title="Waiting for you">
          {users.isError ? (
            <Notice
              tone="danger"
              message={getApiErrorMessage(users.error, "Could not load users.")}
              actionLabel="Try again"
              onAction={() => void users.refetch()}
            />
          ) : (
            <ListGroup>
              <ListRow
                icon="how-to-reg"
                title={t("Access requests")}
                subtitle={requests !== undefined ? t("Waiting: {count}", { count: requests }) : t("Loading…")}
                onPress={() => router.navigate({ pathname: "/(app)/admin/approvals", params: { show: "users" } })}
              />
              <ListRow
                icon="fact-check"
                title={t("Surveys to review")}
                subtitle={buckets ? t("Under QC: {count}", { count: buckets.pendingQc }) : t("Loading…")}
                onPress={() => router.navigate({ pathname: "/(app)/admin/approvals", params: { show: "surveys" } })}
              />
            </ListGroup>
          )}
        </Section>
        <Section title="Surveys">
          {summary.isPending ? (
            <SkeletonList rows={3} />
          ) : summary.isError ? (
            <Notice
              tone="danger"
              message={getApiErrorMessage(summary.error, "Could not load survey totals.")}
              actionLabel="Try again"
              onAction={() => void summary.refetch()}
            />
          ) : summary.data && buckets ? (
            <StatGrid>
              <StatTile label="All surveys" value={summary.data.total} onPress={() => openList("all")} />
              <StatTile label="Submitted today" value={summary.data.today.submitted} />
              <StatTile label="Drafts" value={buckets.fieldDraft} onPress={() => openList("drafts")} />
              <StatTile
                label="Needs correction"
                value={buckets.returned + buckets.rework}
                tone="danger"
                onPress={() => openList("needsCorrection")}
              />
              <StatTile
                label="Under QC"
                value={buckets.pendingQc}
                tone="progress"
                onPress={() => openList("underQc")}
              />
              <StatTile label="Approved" value={buckets.approved} tone="success" onPress={() => openList("approved")} />
            </StatGrid>
          ) : null}
        </Section>
        {users.data ? (
          <Section title="Users" actionLabel="See all" onAction={() => router.navigate("/(app)/admin/users")}>
            <StatGrid>
              <StatTile label="Active users" value={users.data.active} />
              <StatTile label="Disabled users" value={users.data.disabled} />
              <StatTile label="Surveyors" value={users.data.surveyors} />
              <StatTile label="Supervisors" value={users.data.supervisors + users.data.qcSupervisors} />
            </StatGrid>
          </Section>
        ) : null}
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({ body: { padding: spacing.lg, gap: spacing.xl } })
