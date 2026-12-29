import { Button, Icon, Text } from "@/components/ui"
import { formatDateTime } from "@/lib/format-date"
import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing, touchTarget } from "@/theme"
import { Pressable, StyleSheet, View } from "react-native"
import { STEP_TITLES, stepForRemarkSection, type StepId } from "../lib/requirements"
import type { SurveyRecord } from "../types"

/**
 * QC feedback for a returned survey. Corrections always happen on the same survey id:
 * REJECTED → `POST /surveys/:id/reopen` (REOPENED) → edit → `POST /surveys/:id/submit`.
 */
export function CorrectionPanel({
  record,
  canReopen,
  reopening,
  showHint,
  onReopen,
  onGoTo,
}: {
  record: SurveyRecord
  canReopen: boolean
  reopening: boolean
  /** Shown while the survey is open for correction. */
  showHint: boolean
  onReopen: () => void
  /** Opens the step a remark is about. Leave out for people who cannot correct the survey. */
  onGoTo?: (step: StepId) => void
}) {
  const { t } = useI18n()
  const open = (record.qcRemarkThread ?? []).filter((r) => !r.resolvedAt)
  const summary = record.qcRemarks?.trim()

  return (
    <View style={styles.wrap}>
      <Text variant="heading" tone="danger">
        {t("Correction needed")}
      </Text>
      {record.rejectedAt ? (
        <Text variant="caption" tone="secondary">
          {`${t("Returned")} ${formatDateTime(record.rejectedAt)}`}
        </Text>
      ) : null}
      {summary && !open.some((r) => r.body === summary) ? <Text variant="body">{summary}</Text> : null}
      {open.map((remark) => {
        const step = stepForRemarkSection(remark.section, remark.body)
        const parts = [remark.field, remark.reason].filter((p): p is string => Boolean(p))
        const showBody = remark.body !== parts.join(": ")
        return (
          <Pressable
            key={remark.id}
            accessibilityRole={step && onGoTo ? "link" : "text"}
            disabled={!step || !onGoTo || reopening}
            onPress={step && onGoTo ? () => onGoTo(step) : undefined}
            style={styles.remark}
          >
            <View style={styles.flex}>
              {parts.length ? <Text variant="label">{parts.join(" — ")}</Text> : null}
              {showBody ? <Text variant="body">{remark.body}</Text> : null}
              {remark.author ? (
                <Text variant="caption" tone="secondary">
                  {remark.author.fullName}
                </Text>
              ) : null}
            </View>
            {step ? (
              <>
                <Text variant="label" tone={onGoTo ? "action" : "secondary"}>
                  {t(STEP_TITLES[step])}
                </Text>
                {onGoTo ? <Icon name="chevron-right" color={colors.action} /> : null}
              </>
            ) : null}
          </Pressable>
        )
      })}
      {canReopen ? (
        <Button title="Start correction" loading={reopening} onPress={onReopen} />
      ) : showHint ? (
        <Text variant="caption" tone="secondary">
          {t("Fix the items above, then resubmit from the Review step.")}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.dangerMuted,
  },
  remark: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: touchTarget,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  flex: { flex: 1, gap: 2 },
})
