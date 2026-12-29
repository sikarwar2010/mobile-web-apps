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
  Text,
} from "@/components/ui"
import { NotificationRow } from "@/features/inbox/NotificationRow"
import { useNotifications } from "@/features/inbox/use-notifications"
import { usePullRefresh } from "@/lib/hooks/use-pull-refresh"
import { useI18n } from "@/lib/i18n"
import { getApiErrorMessage } from "@/services/api/client"
import { spacing } from "@/theme"
import type { AuthenticatedProfile } from "@/types/user"
import { useRouter } from "expo-router"
import { useCallback, useMemo } from "react"
import { RefreshControl, ScrollView, StyleSheet } from "react-native"
import { useFieldMetrics, useMergedSurveyList } from "../hooks/queries"
import { useOpenSurvey } from "../hooks/use-open-survey"
import { surveyAssignments } from "../lib/assignments"
import type { ListFilterId } from "../lib/list-filters"
import { useSync } from "../offline/SyncProvider"
import { SurveyRow } from "../ui/SurveyRow"
import { SyncCard } from "../ui/SyncCard"

export function areaLabel(profile: AuthenticatedProfile, allWards: string): string {
  const assignments = surveyAssignments(profile)
  const first = assignments[0]
  if (!first) return ""
  const label = `${first.ulbName} · ${first.wardLabel ?? allWards}`
  return assignments.length > 1 ? `${label} +${assignments.length - 1}` : label
}

export function SurveyorHome({
  profile,
  submittedId,
  queuedId,
}: {
  profile: AuthenticatedProfile
  submittedId: string | null
  queuedId: string | null
}) {
  const { t } = useI18n()
  const router = useRouter()
  const metrics = useFieldMetrics("self")
  const drafts = useMergedSurveyList(
    { surveyorId: profile.id, surveyStatus: "DRAFT" },
    { surveyorId: profile.id, surveyStatus: "IN_PROGRESS" }
  )
  const corrections = useMergedSurveyList(
    { surveyorId: profile.id, surveyStatus: "REJECTED" },
    { surveyorId: profile.id, surveyStatus: "REOPENED" }
  )
  const activity = useNotifications()
  const { store, entries, pendingIds } = useSync()
  const queued = queuedId ? entries[store.serverSurveyId(queuedId)] : undefined
  const queuedOnly = Boolean(queued?.submitQueuedAt && !queued.issue && pendingIds.length === 1)
  const submitted = submittedId !== null || (queuedId !== null && queued === undefined)
  const openSurvey = useOpenSurvey(profile)
  const { refetch: refetchMetrics } = metrics
  const { refetch: refetchDrafts } = drafts
  const { refetch: refetchCorrections } = corrections
  const { refetch: refetchActivity } = activity
  const pull = usePullRefresh(
    useCallback(
      () => Promise.all([refetchMetrics(), refetchDrafts(), refetchCorrections(), refetchActivity()]),
      [refetchMetrics, refetchDrafts, refetchCorrections, refetchActivity]
    )
  )
  const openList = (filter: ListFilterId) =>
    router.navigate({ pathname: "/(app)/survey/surveys", params: { filter, at: String(Date.now()) } })

  const lastDraft = useMemo(() => {
    const local = Object.values(entries).flatMap((entry) => (entry.local ? [entry.local.record] : []))
    return [...local, ...drafts.items]
      .filter((survey) => !entries[survey.id]?.submitQueuedAt)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
  }, [entries, drafts.items])
  const totals = metrics.data?.totals
  const recent = activity.data?.pages[0]?.items.slice(0, 3) ?? []

  return (
    <Screen padded={false} edges={TAB_EDGES}>
      <AppHeader title={profile.fullName} subtitle={areaLabel(profile, t("All wards"))} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
      >
        {submitted ? (
          <Notice
            tone="success"
            title="Survey submitted"
            message="It is locked until QC approves it or returns it for correction."
          />
        ) : queued?.submitQueuedAt ? (
          <Notice
            tone="progress"
            title="Waiting to submit"
            message="This survey is sent for review when you are back online."
          />
        ) : null}
        {queuedOnly ? null : <SyncCard />}

        <Section title="My progress">
          {metrics.isPending ? (
            <SkeletonList rows={2} />
          ) : metrics.isError ? (
            <Notice
              tone="danger"
              message={getApiErrorMessage(metrics.error, "Could not load your progress.")}
              actionLabel="Try again"
              onAction={() => void metrics.refetch()}
            />
          ) : totals ? (
            <StatGrid>
              <StatTile label="Created today" value={totals.createdToday} onPress={() => openList("today")} />
              <StatTile label="Drafts" value={totals.fieldDraft} onPress={() => openList("drafts")} />
              <StatTile label="Under QC" value={totals.pendingQc} tone="progress" onPress={() => openList("underQc")} />
              <StatTile label="Approved" value={totals.approved} tone="success" onPress={() => openList("approved")} />
            </StatGrid>
          ) : null}
          {totals ? (
            <Text variant="caption" tone="secondary">
              {t("{submitted} submitted today · {resubmitted} resubmitted after correction", {
                submitted: totals.submittedToday,
                resubmitted: totals.resubmitted,
              })}
            </Text>
          ) : null}
        </Section>

        {corrections.items.length > 0 ? (
          <Section
            title={`${t("Needs correction")} (${(totals?.returned ?? 0) + (totals?.rework ?? 0) || corrections.items.length})`}
            actionLabel="See all"
            onAction={() => openList("needsCorrection")}
          >
            {corrections.items.slice(0, 3).map((survey) => (
              <SurveyRow key={survey.id} survey={survey} onPress={() => openSurvey(survey)} />
            ))}
          </Section>
        ) : null}

        {lastDraft ? (
          <Section title="Continue last draft">
            <SurveyRow survey={lastDraft} onPress={() => openSurvey(lastDraft)} />
          </Section>
        ) : null}

        {recent.length > 0 ? (
          <Section
            title="Recent activity"
            actionLabel="See all"
            onAction={() => router.navigate("/(app)/survey/inbox")}
          >
            <ListGroup>
              {recent.map((item) => (
                <NotificationRow key={item.id} item={item} />
              ))}
            </ListGroup>
          </Section>
        ) : null}

        {metrics.data && metrics.data.wards.length > 1 ? <WardTotals wards={metrics.data.wards} /> : null}
      </ScrollView>
    </Screen>
  )
}

export function WardTotals({ wards }: { wards: NonNullable<ReturnType<typeof useFieldMetrics>["data"]>["wards"] }) {
  const { t } = useI18n()
  return (
    <Section title="By ward">
      <ListGroup>
        {wards.map((ward) => (
          <ListRow
            key={ward.wardId}
            title={[`${t("Ward")} ${ward.wardNumber ?? "—"}`, ward.wardName].filter(Boolean).join(" · ")}
            subtitle={ward.ulbName}
            meta={t("Drafts: {draft} · Under QC: {qc} · To correct: {fix} · Approved: {approved}", {
              draft: ward.totals.fieldDraft,
              qc: ward.totals.pendingQc,
              fix: ward.totals.returned + ward.totals.rework,
              approved: ward.totals.approved,
            })}
          />
        ))}
      </ListGroup>
    </Section>
  )
}

const styles = StyleSheet.create({ body: { padding: spacing.lg, gap: spacing.xl } })
