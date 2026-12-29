import {
  AppHeader,
  Button,
  ConfirmSheet,
  Icon,
  ListGroup,
  Notice,
  Screen,
  Section,
  Text,
  TextField,
} from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { getApiErrorMessage } from "@/services/api/client"
import { rejectSurvey } from "@/services/api/surveys"
import { colors, spacing, touchTarget } from "@/theme"
import { QC_CORRECTION_SECTIONS, QC_CORRECTION_SECTION_LABELS, type QcCorrectionSection } from "@workspace/validation"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Pressable, ScrollView, StyleSheet, View } from "react-native"
import { useInvalidateSurveyLists, useRefreshSurvey } from "../hooks/queries"

const MAX_REMARKS = 2000
const MAX_REASON = 500

/** Sends a survey back to its surveyor with remarks and, when useful, a reason per section. */
export function ReturnSurveyScreen({ surveyId }: { surveyId: string }) {
  const { t } = useI18n()
  const router = useRouter()
  const invalidateLists = useInvalidateSurveyLists()
  const refreshSurvey = useRefreshSurvey(surveyId)
  const [remarks, setRemarks] = useState("")
  const [reasons, setReasons] = useState<Partial<Record<QcCorrectionSection, string>>>({})
  const [showErrors, setShowErrors] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const selected = QC_CORRECTION_SECTIONS.filter((section) => reasons[section] !== undefined)
  const valid = remarks.trim().length > 0 && selected.every((section) => reasons[section]?.trim())

  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      await rejectSurvey(surveyId, {
        qcRemarks: remarks.trim(),
        ...(selected.length
          ? { corrections: selected.map((section) => ({ section, reason: reasons[section]!.trim() })) }
          : {}),
      })
      invalidateLists()
      // The survey screen underneath must not keep offering a review that is already done.
      await refreshSurvey()
      setConfirming(false)
      router.back()
    } catch (e) {
      setError(getApiErrorMessage(e, "This survey could not be returned. Try again."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen padded={false} keyboard>
      <AppHeader title="Return for correction" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {showErrors && !valid ? (
          <Notice tone="danger" message="Add remarks, and a reason for each section you selected." />
        ) : null}
        <TextField
          label="Remarks for the surveyor"
          required
          multiline
          maxLength={MAX_REMARKS}
          value={remarks}
          onChangeText={setRemarks}
          error={showErrors && !remarks.trim() ? "Required" : undefined}
        />
        <Section title="Sections to correct">
          <Text variant="caption" tone="secondary">
            {t("Optional. The surveyor is taken straight to these sections.")}
          </Text>
          <ListGroup>
            {QC_CORRECTION_SECTIONS.map((section) => {
              const checked = reasons[section] !== undefined
              return (
                <View key={section}>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    onPress={() =>
                      setReasons((prev) => {
                        const next = { ...prev }
                        if (checked) delete next[section]
                        else next[section] = ""
                        return next
                      })
                    }
                    style={styles.option}
                  >
                    <Icon
                      name={checked ? "check-box" : "check-box-outline-blank"}
                      color={checked ? colors.primary : colors.textSecondary}
                    />
                    <Text variant="body" style={styles.flex}>
                      {t(QC_CORRECTION_SECTION_LABELS[section])}
                    </Text>
                  </Pressable>
                  {checked ? (
                    <View style={styles.reason}>
                      <TextField
                        label="What needs correcting?"
                        required
                        multiline
                        maxLength={MAX_REASON}
                        value={reasons[section] ?? ""}
                        onChangeText={(text) => setReasons((prev) => ({ ...prev, [section]: text }))}
                        error={showErrors && !reasons[section]?.trim() ? "Required" : undefined}
                      />
                    </View>
                  ) : null}
                </View>
              )
            })}
          </ListGroup>
        </Section>
      </ScrollView>
      <View style={styles.footer}>
        <Button
          title="Return survey"
          variant="danger"
          onPress={() => {
            setShowErrors(true)
            if (valid) setConfirming(true)
          }}
        />
      </View>
      <ConfirmSheet
        visible={confirming}
        title="Return this survey?"
        message="The surveyor sees your remarks and can edit and resubmit the survey."
        confirmLabel="Return survey"
        destructive
        busy={busy}
        error={error}
        onConfirm={() => void send()}
        onClose={() => setConfirming(false)}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: spacing.lg, gap: spacing.xl },
  option: {
    minHeight: touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  reason: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  footer: { padding: spacing.lg, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
})
