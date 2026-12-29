import { AppHeader, FilterChips, Screen, TAB_EDGES } from "@/components/ui"
import { useMergedSurveyList } from "@/features/surveys/hooks/queries"
import { useOpenSurvey } from "@/features/surveys/hooks/use-open-survey"
import { SurveyRow } from "@/features/surveys/ui/SurveyRow"
import { colors, spacing } from "@/theme"
import type { AuthenticatedProfile } from "@/types/user"
import { useState } from "react"
import { StyleSheet, View } from "react-native"
import { useAccessRequests, useDashboardSummary } from "./queries"
import { QueryList } from "./QueryList"
import { UserRow } from "./UserRow"

export type ApprovalKind = "users" | "surveys"

export function ApprovalsScreen({ profile, initial }: { profile: AuthenticatedProfile; initial: ApprovalKind }) {
  const [kind, setKind] = useState<ApprovalKind>(initial)
  const requests = useAccessRequests()
  const summary = useDashboardSummary()
  return (
    <Screen padded={false} edges={TAB_EDGES}>
      <AppHeader title="Approvals" />
      <View style={styles.tools}>
        <FilterChips
          label="Approval type"
          options={[
            { id: "users", label: "Access requests", count: requests.data?.pages[0]?.meta.total },
            { id: "surveys", label: "Surveys to review", count: summary.data?.buckets.pendingQc },
          ]}
          value={kind}
          onChange={setKind}
        />
      </View>
      {kind === "users" ? <AccessRequests /> : <SurveyQueue profile={profile} />}
    </Screen>
  )
}

function AccessRequests() {
  const users = useAccessRequests()
  return (
    <QueryList
      items={users.data?.pages.flatMap((page) => page.items) ?? []}
      query={users}
      empty={{
        title: "No access requests",
        description: "People who sign up appear here until you give them a role.",
        icon: "how-to-reg",
      }}
      renderItem={(user) => <UserRow user={user} />}
    />
  )
}

function SurveyQueue({ profile }: { profile: AuthenticatedProfile }) {
  const list = useMergedSurveyList({ surveyStatus: "SUBMITTED", qcStatus: "PENDING" }, null)
  const openSurvey = useOpenSurvey(profile)
  return (
    <QueryList
      items={list.items}
      query={{
        isPending: list.isLoading,
        isError: list.isError,
        error: list.error,
        refetch: list.refetch,
        hasNextPage: true,
        isFetchingNextPage: list.isFetchingNextPage,
        fetchNextPage: async () => list.fetchNextPage(),
      }}
      empty={{ title: "No surveys to review", icon: "fact-check" }}
      renderItem={(survey) => (
        <View style={styles.survey}>
          <SurveyRow survey={survey} showAssignee onPress={() => openSurvey(survey)} />
        </View>
      )}
    />
  )
}

const styles = StyleSheet.create({
  tools: {
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  survey: { padding: spacing.md, backgroundColor: colors.background },
})
