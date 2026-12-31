import {
  AppHeader,
  Button,
  ConfirmSheet,
  DetailRow,
  ListGroup,
  ListRow,
  Notice,
  Screen,
  Section,
  Sheet,
  SkeletonList,
  StatusView,
} from "@/components/ui"
import { formatDateTime } from "@/lib/format-date"
import { usePullRefresh } from "@/lib/hooks/use-pull-refresh"
import { useI18n } from "@/lib/i18n"
import { useOnline } from "@/lib/network/NetworkProvider"
import { getApiErrorMessage } from "@/services/api/client"
import { approveSurvey, assignSurvey, reopenSurvey } from "@/services/api/surveys"
import { colors, spacing } from "@/theme"
import type { AuthenticatedProfile } from "@/types/user"
import { useRouter } from "expo-router"
import { useState } from "react"
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native"
import { useFieldMetrics, useInvalidateSurveyLists, useSurveyHistory } from "../hooks/queries"
import { useSurveyView } from "../hooks/use-survey-view"
import { canSubmit, fieldBucket, isFieldEditable } from "../lib/lifecycle"
import type { StepId } from "../lib/requirements"
import { surveySnapshot } from "../lib/snapshot"
import { surveyListLabel } from "../lib/survey-list-label"
import type { SurveyRecord } from "../types"
import { CorrectionPanel } from "../ui/CorrectionPanel"
import { StatusBadge } from "../ui/primitives"
import { ReviewSection } from "../ui/ReviewSection"
import { SyncPill } from "../ui/SurveyRow"
import { SurveySelect } from "../ui/SurveySelect"

/** Same words as the inbox for the action names the history endpoint sends. */
const HISTORY_LABELS: Record<string, string> = {
  Submitted: "Submitted for review",
  Rejected: "Returned for correction",
  Reopened: "Correction started",
  "Status In Progress": "Survey in progress",
}

/** The history endpoint sends dates already formatted, and "—" where it has no value. */
function filledText(value: string | null | undefined): string | undefined {
  return value && value !== "—" ? value : undefined
}

/**
 * Read-only survey with the actions the signed-in user holds. Permissions only decide what is shown:
 * the API checks role, area and survey status again for every action.
 */
export function SurveyDetailScreen({ surveyId, profile }: { surveyId: string; profile: AuthenticatedProfile }) {
  const { t } = useI18n()
  const router = useRouter()
  const online = useOnline()
  const { record, entry, query } = useSurveyView(surveyId)
  const history = useSurveyHistory(surveyId)
  const invalidateLists = useInvalidateSurveyLists()
  const [sheet, setSheet] = useState<"approve" | "assign" | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pull = usePullRefresh(() => Promise.all([query.refetch(), history.refetch()]))
  const back = () => (router.canGoBack() ? router.back() : router.replace("/"))

  if (!record) {
    return (
      <Screen padded={false}>
        <AppHeader title="Survey details" onBack={back} />
        {query.isPending && query.fetchStatus !== "idle" ? (
          <SkeletonList rows={6} />
        ) : (
          <StatusView
            variant="error"
            title="Could not load survey"
            description={getApiErrorMessage(query.error, "Check your connection and try again.")}
            actionLabel="Try again"
            onAction={() => void query.refetch()}
          />
        )}
      </Screen>
    )
  }

  const can = (permission: string) => profile.permissions.includes(permission)
  const isWorker = record.createdById === profile.id || record.assignedToId === profile.id
  const bucket = fieldBucket(record.surveyStatus, record.qcStatus)
  const label = surveyListLabel(
    {
      propertyId: record.propertyId,
      houseDoorNo: record.houseDoorNo,
      respondentName: record.respondentName,
      relationshipWithOwner: record.relationshipWithOwner,
      wardNumber: record.ward?.wardNumber ?? null,
      coOwners: record.coOwners,
    },
    t
  )
  const inReview = record.surveyStatus === "SUBMITTED" && !isWorker
  const canApprove = inReview && can("survey:approve")
  const canReturn = inReview && can("survey:reject")
  const canAssign = can("survey:assign") && canSubmit(record.surveyStatus)
  const canContinue = isWorker && isFieldEditable(record.surveyStatus) && !entry?.submitQueuedAt

  const run = async (action: () => Promise<unknown>, done: () => void) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      invalidateLists()
      await Promise.all([query.refetch(), history.refetch()])
      done()
    } catch (e) {
      setError(getApiErrorMessage(e, "This did not go through. Try again."))
    } finally {
      setBusy(false)
    }
  }
  const openForm = (step?: StepId) =>
    router.push({ pathname: "/(app)/surveys/[id]/edit", params: { id: record.id, ...(step ? { step } : {}) } })
  const mustReopen = isWorker && record.surveyStatus === "REJECTED"
  const startCorrection = (step?: StepId) =>
    void run(
      () => reopenSurvey(record.id),
      () => openForm(step)
    )

  return (
    <Screen padded={false}>
      <AppHeader title={label.title} subtitle={label.subtitle} onBack={back} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
      >
        <View style={styles.badges}>
          <StatusBadge bucket={bucket} />
          <SyncPill surveyId={record.id} />
        </View>
        {error && sheet === null ? <Notice tone="danger" message={error} /> : null}
        {entry?.submitQueuedAt ? (
          <Notice
            tone="progress"
            title="Waiting to submit"
            message="This survey is sent for review when you are back online."
          />
        ) : null}
        {bucket === "needsCorrection" ? (
          <CorrectionPanel
            record={record}
            canReopen={mustReopen}
            reopening={busy}
            showHint={false}
            onReopen={() => startCorrection()}
            onGoTo={mustReopen ? startCorrection : canContinue ? openForm : undefined}
          />
        ) : null}
        <ListGroup>
          <DetailRow label="Surveyor" value={record.assignedTo?.fullName} />
          <DetailRow label="Created" value={formatDateTime(record.createdAt)} />
          <DetailRow label="Submitted" value={formatDateTime(record.submittedAt)} />
          {record.approvedAt ? <DetailRow label="Approved" value={formatDateTime(record.approvedAt)} /> : null}
          {record.rejectedAt ? <DetailRow label="Returned" value={formatDateTime(record.rejectedAt)} /> : null}
        </ListGroup>
        <ReviewSection
          snapshot={surveySnapshot(record, record, entry?.photos)}
          record={record}
          editable={false}
          onEdit={() => undefined}
        />
        <Section title="History">
          {history.isPending && history.fetchStatus !== "idle" ? (
            <SkeletonList rows={2} />
          ) : history.isError ? (
            <Notice
              tone="danger"
              message={getApiErrorMessage(history.error, "Could not load the history.")}
              actionLabel="Try again"
              onAction={() => void history.refetch()}
            />
          ) : history.data?.length ? (
            <ListGroup>
              {history.data.map((row, index) => (
                <ListRow
                  key={`${row.when}-${index}`}
                  title={t(HISTORY_LABELS[row.action] ?? row.action)}
                  subtitle={filledText(row.details)}
                  meta={[row.actor, row.role, row.source, row.when].filter(filledText).join(" · ")}
                />
              ))}
            </ListGroup>
          ) : (
            <Notice tone="neutral" message="No history yet." />
          )}
        </Section>
      </ScrollView>

      {canContinue || canApprove || canReturn || canAssign ? (
        <View style={styles.footer}>
          {canReturn ? (
            <Button
              title="Return"
              variant="secondary"
              disabled={!online}
              onPress={() => router.push({ pathname: "/(app)/surveys/[id]/return", params: { id: record.id } })}
              style={styles.flex}
            />
          ) : null}
          {canApprove ? (
            <Button
              title="Approve"
              disabled={!online}
              onPress={() => {
                setError(null)
                setSheet("approve")
              }}
              style={styles.flex}
            />
          ) : null}
          {canAssign ? (
            <Button
              title={record.assignedToId ? "Change surveyor" : "Assign surveyor"}
              variant={canContinue ? "secondary" : "primary"}
              disabled={!online}
              onPress={() => {
                setError(null)
                setSheet("assign")
              }}
              style={styles.flex}
            />
          ) : null}
          {canContinue ? <Button title="Continue survey" onPress={() => openForm()} style={styles.flex} /> : null}
        </View>
      ) : null}

      <ConfirmSheet
        visible={sheet === "approve"}
        title="Approve this survey?"
        message={t("{survey} is marked approved and locked.", { survey: label.title })}
        confirmLabel="Approve survey"
        busy={busy}
        error={error}
        onClose={() => setSheet(null)}
        onConfirm={() =>
          void run(
            () => approveSurvey(record.id),
            () => setSheet(null)
          )
        }
      />
      {sheet === "assign" ? (
        <AssignSheet
          record={record}
          busy={busy}
          error={error}
          onClose={() => setSheet(null)}
          onAssign={(userId) =>
            void run(
              () => assignSurvey(record.id, userId),
              () => setSheet(null)
            )
          }
        />
      ) : null}
    </Screen>
  )
}

function AssignSheet({
  record,
  busy,
  error,
  onClose,
  onAssign,
}: {
  record: SurveyRecord
  busy: boolean
  error: string | null
  onClose: () => void
  onAssign: (userId: string) => void
}) {
  const team = useFieldMetrics("team")
  const [userId, setUserId] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  return (
    <Sheet
      visible
      title="Assign surveyor"
      onClose={onClose}
      footer={
        <Button
          title="Assign"
          loading={busy}
          onPress={() => (userId ? onAssign(userId) : setMissing(true))}
          style={styles.flex}
        />
      }
    >
      {error ? <Notice tone="danger" message={error} /> : null}
      <SurveySelect
        label="Surveyor"
        required
        options={(team.data?.surveyors ?? [])
          .filter((surveyor) => surveyor.userId !== record.assignedToId)
          .map((surveyor) => ({ value: surveyor.userId, label: surveyor.fullName }))}
        value={userId}
        loading={team.isPending}
        error={team.isError ? getApiErrorMessage(team.error) : missing && !userId ? "Required" : undefined}
        onRetry={team.isError ? () => void team.refetch() : undefined}
        onChange={setUserId}
      />
    </Sheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: spacing.lg, gap: spacing.xl },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  footer: {
    flexDirection: "row",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
})
