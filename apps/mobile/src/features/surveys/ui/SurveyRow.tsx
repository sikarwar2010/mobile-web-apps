import { Pill, Text, type StatusTone } from "@/components/ui"
import { formatDateTime } from "@/lib/format-date"
import { useI18n } from "@/lib/i18n"
import { useOnline } from "@/lib/network/NetworkProvider"
import { colors, radius, spacing } from "@/theme"
import { Pressable, StyleSheet, View } from "react-native"
import { fieldBucket } from "../lib/lifecycle"
import { surveyListLabel } from "../lib/survey-list-label"
import { OFFLINE_STATE_LABELS, offlineState, type OfflineState } from "../offline/outbox"
import { useSync } from "../offline/SyncProvider"
import type { SurveyRecord } from "../types"
import { StatusBadge } from "./primitives"

const STATE_TONE: Record<OfflineState, StatusTone> = {
  savedLocally: "warning",
  waiting: "warning",
  syncing: "progress",
  synced: "success",
  failed: "danger",
  conflict: "warning",
}

/** What this device still has to send for a survey. Nothing is shown when everything is on the server. */
export function SyncPill({ surveyId }: { surveyId: string }) {
  const { t } = useI18n()
  const online = useOnline()
  const { entries, pendingIds, syncingIds } = useSync()
  if (!pendingIds.includes(surveyId)) return null
  const state = offlineState({
    hasWork: true,
    issue: entries[surveyId]?.issue ?? null,
    syncing: syncingIds.has(surveyId),
    online,
  })
  return <Pill label={t(OFFLINE_STATE_LABELS[state])} tone={STATE_TONE[state]} />
}

export function SurveyRow({
  survey,
  showAssignee,
  onPress,
}: {
  survey: SurveyRecord
  showAssignee?: boolean
  onPress: () => void
}) {
  const { t } = useI18n()
  const bucket = fieldBucket(survey.surveyStatus, survey.qcStatus)
  const label = surveyListLabel(
    {
      propertyId: survey.propertyId,
      houseDoorNo: survey.houseDoorNo,
      respondentName: survey.respondentName,
      relationshipWithOwner: survey.relationshipWithOwner,
      wardNumber: survey.ward?.wardNumber ?? null,
      coOwners: survey.coOwners,
    },
    t
  )
  const subtitle = [label.subtitle, showAssignee ? survey.assignedTo?.fullName : null].filter(Boolean).join(" · ")
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Text variant="bodyStrong" numberOfLines={2}>
        {label.title}
      </Text>
      {subtitle ? (
        <Text variant="label" tone="secondary" numberOfLines={2}>
          {subtitle}
        </Text>
      ) : null}
      <Text variant="caption" tone="secondary">
        {`${t("Updated")} ${formatDateTime(survey.updatedAt)}`}
      </Text>
      <View style={styles.badges}>
        <StatusBadge bucket={bucket} />
        <SyncPill surveyId={survey.id} />
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    gap: spacing.xs,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pressed: { backgroundColor: colors.surfaceMuted },
  // Badges have their own row so a long Property ID is never broken to make room for them.
  badges: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.xs },
})
