import { AppHeader, Notice, Screen, Section, SkeletonList, StatGrid, StatTile, TAB_EDGES, Text } from "@/components/ui"
import { usePullRefresh } from "@/lib/hooks/use-pull-refresh"
import { useI18n } from "@/lib/i18n"
import { getApiErrorMessage } from "@/services/api/client"
import { spacing } from "@/theme"
import { primaryRoleName, roleDisplayName, type AuthenticatedProfile } from "@/types/user"
import { useRouter } from "expo-router"
import { RefreshControl, ScrollView, StyleSheet } from "react-native"
import { useFieldMetrics, useMergedSurveyList } from "../hooks/queries"
import { useOpenSurvey } from "../hooks/use-open-survey"
import type { ListFilterId } from "../lib/list-filters"
import { SurveyRow } from "../ui/SurveyRow"
import { areaLabel, WardTotals } from "./SurveyorHome"

/** Team progress. Every number comes from `GET /surveys/field-metrics?scope=team`, scoped by the API. */
export function SupervisorHome({ profile }: { profile: AuthenticatedProfile }) {
  const { t } = useI18n()
  const router = useRouter()
  const metrics = useFieldMetrics("team")
  const pending = useMergedSurveyList({ surveyStatus: "SUBMITTED", qcStatus: "PENDING" }, null)
  const openSurvey = useOpenSurvey(profile)
  const pull = usePullRefresh(() => Promise.all([metrics.refetch(), pending.refetch()]))
  const totals = metrics.data?.totals
  const openList = (filter: ListFilterId) =>
    router.navigate({ pathname: "/(app)/survey/reviews", params: { filter, at: String(Date.now()) } })
  const role = primaryRoleName(profile)
  return (
    <Screen padded={false} edges={TAB_EDGES}>
      <AppHeader
        title={profile.fullName}
        subtitle={[role ? t(roleDisplayName(role)) : null, areaLabel(profile, t("All wards"))]
          .filter(Boolean)
          .join(" · ")}
      />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
      >
        {metrics.isPending ? (
          <SkeletonList rows={4} />
        ) : metrics.isError ? (
          <Notice
            tone="danger"
            message={getApiErrorMessage(metrics.error, "Could not load team progress.")}
            actionLabel="Try again"
            onAction={() => void metrics.refetch()}
          />
        ) : metrics.data && totals ? (
          <>
            <Section title="Today">
              <StatGrid>
                <StatTile
                  label="Active surveyors"
                  value={`${metrics.data.activeSurveyorCount ?? 0} / ${metrics.data.assignedSurveyorCount ?? 0}`}
                  onPress={() => router.navigate("/(app)/survey/team")}
                />
                <StatTile label="Submitted today" value={totals.submittedToday} />
              </StatGrid>
            </Section>
            <Section title="Team surveys">
              <StatGrid>
                <StatTile
                  label="Under QC"
                  value={totals.pendingQc}
                  tone="progress"
                  onPress={() => openList("underQc")}
                />
                <StatTile
                  label="Needs correction"
                  value={totals.returned + totals.rework}
                  tone="danger"
                  onPress={() => openList("needsCorrection")}
                />
                <StatTile label="Drafts" value={totals.fieldDraft} onPress={() => openList("drafts")} />
                <StatTile
                  label="Approved"
                  value={totals.approved}
                  tone="success"
                  onPress={() => openList("approved")}
                />
              </StatGrid>
              <Text variant="caption" tone="secondary">
                {t("{created} created today · {resubmitted} resubmitted after correction · {total} total", {
                  created: totals.createdToday,
                  resubmitted: totals.resubmitted,
                  total: totals.total,
                })}
              </Text>
            </Section>
          </>
        ) : null}
        {pending.items.length > 0 ? (
          <Section title="Waiting for review" actionLabel="See all" onAction={() => openList("underQc")}>
            {pending.items.slice(0, 5).map((survey) => (
              <SurveyRow key={survey.id} survey={survey} showAssignee onPress={() => openSurvey(survey)} />
            ))}
          </Section>
        ) : null}
        {metrics.data && metrics.data.wards.length > 0 ? <WardTotals wards={metrics.data.wards} /> : null}
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({ body: { padding: spacing.lg, gap: spacing.xl } })
