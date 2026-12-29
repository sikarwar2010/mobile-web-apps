import { AppHeader, Button, Icon, Pill, Sheet, Text } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing, touchTarget } from "@/theme"
import { useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import type { FieldBucket } from "../lib/lifecycle"
import { stepOrdinal } from "../lib/navigation"
import { HEADER_TITLES, STEP_IDS, type StepId, type StepProgress } from "../lib/requirements"
import { syncChip, type SyncStatus } from "../lib/sync-state"
import { StatusBadge } from "./primitives"

/** Compact header: where you are, how much is done, whether it is saved. The step list opens on tap. */
export function SurveyHeader({
  title,
  subtitle,
  step,
  progress,
  completionPercent,
  bucket,
  syncStatus,
  onBack,
  onRetrySync,
  onSelectStep,
}: {
  title: string
  subtitle: string
  step: StepId
  progress: Record<StepId, StepProgress>
  completionPercent: number
  bucket: FieldBucket
  /** Null in read-only views, where the review status is shown instead. */
  syncStatus: SyncStatus | null
  onBack: () => void
  onRetrySync: () => void
  onSelectStep: (step: StepId) => void
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const ordinal = stepOrdinal(step)
  const chip = syncStatus ? syncChip(syncStatus) : null
  return (
    <View style={styles.header}>
      <AppHeader
        title={title}
        subtitle={subtitle}
        onBack={onBack}
        right={<View style={styles.badge}>{chip ? null : <StatusBadge bucket={bucket} />}</View>}
      />
      <View style={styles.stepRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityHint={t("Shows all steps")}
          onPress={() => setOpen(true)}
          style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
        >
          <Text variant="label" tone="secondary">
            {t("Step {step} of {total}", { step: ordinal.index, total: ordinal.total })}
          </Text>
          <Icon name="expand-more" size={20} color={colors.primary} />
        </Pressable>
        {chip ? (
          <Pressable
            accessibilityRole={chip.canRetry ? "button" : undefined}
            accessibilityLiveRegion="polite"
            accessibilityHint={chip.canRetry ? t("Try again") : undefined}
            disabled={!chip.canRetry}
            onPress={onRetrySync}
            style={styles.sync}
          >
            <Pill label={t(chip.label)} tone={chip.tone} icon={chip.canRetry ? "refresh" : undefined} />
          </Pressable>
        ) : null}
      </View>
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityLabel={t("Survey progress")}
        accessibilityValue={{ min: 0, max: 100, now: completionPercent }}
      >
        <View style={[styles.fill, { width: `${completionPercent}%` }]} />
      </View>
      <Sheet visible={open} title="Survey steps" onClose={() => setOpen(false)}>
        <View>
          {STEP_IDS.map((id) => {
            const { missing, filled } = progress[id]
            const done = missing.length === 0 && filled > 0
            const current = id === step
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityState={{ selected: current }}
                onPress={() => {
                  setOpen(false)
                  onSelectStep(id)
                }}
                style={({ pressed }) => [styles.option, current && styles.optionCurrent, pressed && styles.pressed]}
              >
                <Icon
                  name={done ? "check-circle" : "radio-button-unchecked"}
                  color={done ? colors.success : colors.textDisabled}
                />
                <Text variant={current ? "bodyStrong" : "body"} style={styles.flex}>
                  {t(HEADER_TITLES[id])}
                </Text>
                {missing.length > 0 ? (
                  <Text variant="caption" tone="secondary">
                    {t("{count} left", { count: missing.length })}
                  </Text>
                ) : null}
              </Pressable>
            )
          })}
        </View>
      </Sheet>
    </View>
  )
}

export function BottomActionBar({
  onBack,
  nextTitle,
  onNext,
  nextDisabled,
  busy,
}: {
  onBack?: () => void
  nextTitle: string
  onNext: () => void
  nextDisabled?: boolean
  busy?: boolean
}) {
  return (
    <View style={styles.footer}>
      {onBack ? <Button title="Back" variant="secondary" disabled={busy} onPress={onBack} style={styles.back} /> : null}
      <Button title={nextTitle} loading={busy} disabled={nextDisabled} onPress={onNext} style={styles.flex} />
    </View>
  )
}

const styles = StyleSheet.create({
  header: { backgroundColor: colors.surface },
  badge: { paddingRight: spacing.md },
  stepRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
  },
  stepButton: {
    minHeight: touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    borderRadius: radius.sm,
  },
  sync: { minHeight: touchTarget, justifyContent: "center" },
  track: { height: 4, backgroundColor: colors.border },
  fill: { height: 4, backgroundColor: colors.success },
  option: {
    minHeight: touchTarget + 4,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
  },
  optionCurrent: { backgroundColor: colors.primaryMuted },
  pressed: { backgroundColor: colors.surfaceMuted },
  flex: { flex: 1 },
  footer: {
    flexDirection: "row",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  back: { minWidth: 104 },
})
