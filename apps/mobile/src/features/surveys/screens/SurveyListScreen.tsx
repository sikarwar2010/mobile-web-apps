import { AppHeader, FilterChips, Screen, SearchField, SkeletonList, StatusView, TAB_EDGES } from "@/components/ui"
import { useDebounced } from "@/lib/hooks/use-debounced"
import { usePullRefresh } from "@/lib/hooks/use-pull-refresh"
import { getApiErrorMessage } from "@/services/api/client"
import { colors, spacing } from "@/theme"
import type { AuthenticatedProfile } from "@/types/user"
import { useMemo, useState } from "react"
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from "react-native"
import { localDayStartIso, useFieldMetrics, useMergedSurveyList, type SurveyListFilter } from "../hooks/queries"
import { useOpenSurvey } from "../hooks/use-open-survey"
import { LIST_FILTERS, type ListFilterId } from "../lib/list-filters"
import { useSync } from "../offline/SyncProvider"
import type { SurveyRecord } from "../types"
import { SurveyRow } from "../ui/SurveyRow"
import { SurveySelect } from "../ui/SurveySelect"

const ALL_WARDS = "all"

export function SurveyListScreen({
  profile,
  initialFilter,
  surveyorId,
  title,
  onBack,
}: {
  profile: AuthenticatedProfile
  initialFilter: ListFilterId
  /** Restrict to one surveyor's assigned surveys (own list or supervisor drill-down). */
  surveyorId: string | null
  title: string
  /** Omitted when the list is a tab. */
  onBack?: () => void
}) {
  const [filterId, setFilterId] = useState<ListFilterId>(initialFilter)
  const [searchText, setSearchText] = useState("")
  const [wardId, setWardId] = useState<string>(ALL_WARDS)
  const search = useDebounced(searchText.trim())
  const isSelf = surveyorId === profile.id
  const metrics = useFieldMetrics(isSelf ? "self" : "team")
  const { entries } = useSync()
  const openSurvey = useOpenSurvey(profile)

  const definition = LIST_FILTERS.find((item) => item.id === filterId) ?? LIST_FILTERS[0]!
  const filters = useMemo<SurveyListFilter[]>(
    () =>
      definition.statuses.map((status) => ({
        ...status,
        ...(surveyorId ? { surveyorId } : {}),
        ...(wardId === ALL_WARDS ? {} : { wardId }),
        ...(search ? { search } : {}),
        ...(definition.id === "today" ? { dateFrom: localDayStartIso() } : {}),
      })),
    [definition, surveyorId, wardId, search]
  )
  const list = useMergedSurveyList(filters[0]!, filters[1] ?? null)
  const pull = usePullRefresh(list.refetch)

  const wardOptions = useMemo(() => {
    const wards = metrics.data?.wards ?? []
    if (wards.length < 2) return []
    return [
      { value: ALL_WARDS, label: "All wards" },
      ...wards.map((ward) => ({
        value: ward.wardId,
        label: [ward.wardNumber, ward.wardName].filter(Boolean).join(" · ") || "—",
      })),
    ]
  }, [metrics.data?.wards])

  // Surveys that exist only on this phone are not in any server list yet.
  const localOnly = useMemo(() => {
    if (!isSelf || !(["all", "today", "drafts"] as const).some((id) => id === filterId)) return []
    const needle = search.toLowerCase()
    return Object.values(entries)
      .flatMap((entry) => (entry.local ? [entry.local.record] : []))
      .filter((record) => wardId === ALL_WARDS || record.wardId === wardId)
      .filter((record) => {
        if (!needle) return true
        const ownerHit = (record.coOwners ?? []).some((owner) => (owner.name ?? "").toLowerCase().includes(needle))
        return (
          ownerHit ||
          (record.respondentName ?? "").toLowerCase().includes(needle) ||
          record.propertyId.toLowerCase().includes(needle) ||
          (record.mobileNumber ?? "").toLowerCase().includes(needle)
        )
      })
  }, [isSelf, filterId, search, entries, wardId])
  const items = useMemo<SurveyRecord[]>(() => [...localOnly, ...list.items], [localOnly, list.items])

  return (
    <Screen padded={false} edges={onBack ? undefined : TAB_EDGES}>
      <AppHeader title={title} onBack={onBack} />
      <View style={styles.tools}>
        <View style={styles.inset}>
          <SearchField
            value={searchText}
            onChangeText={setSearchText}
            placeholder="Search Property ID, owner or mobile"
          />
        </View>
        <FilterChips label="Survey status" options={LIST_FILTERS} value={filterId} onChange={setFilterId} />
        {wardOptions.length > 0 ? (
          <View style={styles.inset}>
            <SurveySelect
              label="Ward"
              options={wardOptions}
              value={wardId}
              onChange={(next) => setWardId(next ?? ALL_WARDS)}
            />
          </View>
        ) : null}
      </View>
      {list.isLoading && items.length === 0 ? (
        <SkeletonList rows={6} />
      ) : list.isError && items.length === 0 ? (
        <StatusView
          variant="error"
          title="Could not load surveys"
          description={getApiErrorMessage(list.error)}
          actionLabel="Try again"
          onAction={() => void list.refetch()}
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(survey) => survey.id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={Separator}
          initialNumToRender={8}
          windowSize={7}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          renderItem={({ item }) => (
            <SurveyRow survey={item} showAssignee={!surveyorId} onPress={() => openSurvey(item)} />
          )}
          onEndReachedThreshold={0.4}
          onEndReached={list.fetchNextPage}
          refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
          ListEmptyComponent={
            <StatusView
              variant="empty"
              icon={search ? "search-off" : "assignment"}
              title={search ? "No surveys match your search" : "No surveys here yet"}
              description={search ? "Check the spelling, or search by Property ID." : undefined}
              actionLabel={search || filterId !== "all" ? "Show all surveys" : undefined}
              onAction={
                search || filterId !== "all"
                  ? () => {
                      setSearchText("")
                      setFilterId("all")
                      setWardId(ALL_WARDS)
                    }
                  : undefined
              }
            />
          }
          ListFooterComponent={
            list.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.more} /> : null
          }
        />
      )}
    </Screen>
  )
}

function Separator() {
  return <View style={styles.separator} />
}

const styles = StyleSheet.create({
  tools: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  inset: { paddingHorizontal: spacing.lg },
  list: { padding: spacing.lg, flexGrow: 1 },
  separator: { height: spacing.sm },
  more: { marginVertical: spacing.lg },
})
