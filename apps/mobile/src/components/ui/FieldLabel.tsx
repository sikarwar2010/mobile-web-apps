import { useI18n } from "@/lib/i18n"
import { StyleSheet, View } from "react-native"
import { Icon } from "./Icon"
import { colors, spacing } from "@/theme"
import { Text } from "./Text"

/** Visible label above every input. Required fields carry one consistent mark. */
export function FieldLabel({ label, required }: { label: string; required?: boolean }) {
  const { t } = useI18n()
  if (!label.trim()) return null
  return (
    <Text variant="label">
      {t(label)}
      {required ? (
        <Text variant="label" tone="danger">
          {" "}
          *
        </Text>
      ) : null}
    </Text>
  )
}

/** Error text always comes with an icon, so it never relies on colour alone. */
export function FieldMessage({ error, helper }: { error?: string | null; helper?: string }) {
  const { t } = useI18n()
  if (error) {
    return (
      <View style={styles.row} accessibilityLiveRegion="polite">
        <Icon name="error-outline" size={16} color={colors.danger} />
        <Text variant="caption" tone="danger" style={styles.text}>
          {t(error)}
        </Text>
      </View>
    )
  }
  if (!helper) return null
  return (
    <Text variant="caption" tone="secondary">
      {t(helper)}
    </Text>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing.xs },
  text: { flex: 1 },
})
