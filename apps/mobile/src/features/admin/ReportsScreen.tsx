import {
  AppHeader,
  FilterChips,
  ListGroup,
  ListRow,
  Notice,
  Screen,
  SearchField,
  Section,
  SelectField,
  SkeletonList,
  StatGrid,
  StatTile,
  StatusView,
  TAB_EDGES,
} from "@/components/ui"
import { useFieldMetrics } from "@/features/surveys/hooks/queries"
import { usePullRefresh } from "@/lib/hooks/use-pull-refresh"
import { useI18n } from "@/lib/i18n"
import type { AreaKpis } from "@/services/api/admin"
import { getApiErrorMessage } from "@/services/api/client"
import { colors, spacing } from "@/theme"
import { useRouter } from "expo-router"
import { useState } from "react"
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native"
import { useAreaKpis, useGeography, useWardReport } from "./queries"

type ReportKind = "district" | "ulb" | "ward" | "surveyor"
const KINDS = [
  { id: "district", label: "District" },
  { id: "ulb", label: "Municipality" },
  { id: "ward", label: "Ward" },
  { id: "surveyor", label: "Surveyor" },
] as const
const ALL = "all"

/** Survey totals by area and surveyor. All figures are read from the server for the chosen area. */
export function ReportsScreen() {
  const { t } = useI18n()
  const router = useRouter()
  const [kind, setKind] = useState<ReportKind>("district")
  const [districtId, setDistrictId] = useState<string>(ALL)
  const [ulbId, setUlbId] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const geography = useGeography()
  const districts = (geography.data ?? []).flatMap((state) => state.children)
  const ulbs = districts.filter((item) => districtId === ALL || item.id === districtId).flatMap((item) => item.children)
  const kpis = useAreaKpis(
    kind === "ulb" ? { ulbId: ulbId ?? "" } : districtId === ALL ? {} : { districtId },
    kind === "district" || (kind === "ulb" && Boolean(ulbId))
  )
  const wards = useWardReport(kind === "ward" ? ulbId : null)
  const team = useFieldMetrics("team")
  const active = kind === "surveyor" ? team : kind === "ward" ? wards : kpis
  const pull = usePullRefresh(active.refetch)
  const needsUlb = (kind === "ulb" || kind === "ward") && !ulbId
  const needle = search.trim().toLowerCase()

  return (
    <Screen padded={false} edges={TAB_EDGES}>
      <AppHeader title="Reports" />
      <View style={styles.tools}>
        <FilterChips label="Report type" options={KINDS} value={kind} onChange={setKind} />
      </View>
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
      >
        {kind !== "surveyor" ? (
          <SelectField
            label="District"
            options={[
              { value: ALL, label: t("All districts") },
              ...districts.map((item) => ({ value: item.id, label: item.name })),
            ]}
            value={districtId}
            loading={geography.isPending}
            error={geography.isError ? getApiErrorMessage(geography.error) : undefined}
            onRetry={geography.isError ? () => void geography.refetch() : undefined}
            onChange={(next) => {
              setDistrictId(next ?? ALL)
              setUlbId(null)
            }}
          />
        ) : (
          <SearchField value={search} onChangeText={setSearch} placeholder="Search surveyors" />
        )}
        {kind === "ulb" || kind === "ward" ? (
          <SelectField
            label="City / Town (ULB)"
            options={ulbs.map((item) => ({ value: item.id, label: item.name }))}
            value={ulbId}
            loading={geography.isPending}
            onChange={setUlbId}
          />
        ) : null}
        {needsUlb ? (
          <Notice tone="neutral" message="Choose a city or town to see its report." />
        ) : active.isPending ? (
          <SkeletonList rows={4} />
        ) : active.isError ? (
          <StatusView
            variant="error"
            title="Could not load this report"
            description={getApiErrorMessage(active.error)}
            actionLabel="Try again"
            onAction={() => void active.refetch()}
          />
        ) : kind === "ward" ? (
          <ListGroup>
            {(wards.data ?? []).map((ward) => (
              <ListRow
                key={ward.wardId}
                title={[ward.wardNumber, ward.wardName].filter(Boolean).join(" · ")}
                subtitle={t("Surveys: {total} · Surveyors: {surveyors}", {
                  total: ward.totalProperties,
                  surveyors: ward.activeSurveyors,
                })}
                meta={t("Drafts: {draft} · Under QC: {qc} · To correct: {fix} · Approved: {approved}", {
                  draft: ward.draft,
                  qc: ward.submitted,
                  fix: ward.returned,
                  approved: ward.qcApproved,
                })}
              />
            ))}
          </ListGroup>
        ) : kind === "surveyor" ? (
          <ListGroup>
            {(team.data?.surveyors ?? [])
              .filter((item) => item.fullName.toLowerCase().includes(needle))
              .map((item) => (
                <ListRow
                  key={item.userId}
                  title={item.fullName}
                  subtitle={t("Surveys: {total} · Submitted today: {today}", {
                    total: item.totals.total,
                    today: item.submittedToday,
                  })}
                  meta={t("Drafts: {draft} · Under QC: {qc} · To correct: {fix} · Approved: {approved}", {
                    draft: item.totals.fieldDraft,
                    qc: item.totals.pendingQc,
                    fix: item.totals.returned + item.totals.rework,
                    approved: item.totals.approved,
                  })}
                  onPress={() =>
                    router.push({
                      pathname: "/(app)/surveys",
                      params: { surveyorId: item.userId, title: item.fullName },
                    })
                  }
                />
              ))}
          </ListGroup>
        ) : kpis.data ? (
          <Kpis data={kpis.data} />
        ) : null}
      </ScrollView>
    </Screen>
  )
}

function Kpis({ data }: { data: AreaKpis }) {
  return (
    <Section title="Surveys">
      <StatGrid>
        <StatTile label="All surveys" value={data.totalProperties} />
        <StatTile label="Submitted today" value={data.submittedToday} />
        <StatTile label="Drafts and corrections in progress" value={data.draftSurveys} />
        <StatTile label="Returned" value={data.returned} tone="danger" />
        <StatTile label="Under QC" value={data.submittedSurveys} tone="progress" />
        <StatTile label="Approved" value={data.qcApproved} tone="success" />
      </StatGrid>
    </Section>
  )
}

const styles = StyleSheet.create({
  tools: {
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  body: { padding: spacing.lg, gap: spacing.lg },
})
