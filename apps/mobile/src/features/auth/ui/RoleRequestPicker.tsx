import { FieldLabel, Icon, Text } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing } from "@/theme"
import type { RequestableRole } from "@/types/user"
import { Pressable, StyleSheet, View } from "react-native"

const OPTIONS: { value: RequestableRole; title: string; description: string }[] = [
  { value: "SURVEYOR", title: "Surveyor", description: "Fill in and submit property surveys in the field." },
  {
    value: "FIELD_SUPERVISOR",
    title: "Supervisor",
    description: "Follow surveyors and return surveys for correction.",
  },
]

export function RoleRequestPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: RequestableRole | null
  onChange: (role: RequestableRole) => void
  disabled?: boolean
}) {
  const { t } = useI18n()
  return (
    <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={t("Requested role")}>
      <FieldLabel label="Requested role" required />
      {OPTIONS.map((option) => {
        const selected = value === option.value
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected, disabled }}
            accessibilityLabel={`${t(option.title)}. ${t(option.description)}`}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            style={[styles.option, selected && styles.selected, disabled && styles.disabled]}
          >
            <Icon
              name={selected ? "radio-button-checked" : "radio-button-unchecked"}
              color={selected ? colors.action : colors.textSecondary}
            />
            <View style={styles.copy}>
              <Text variant="bodyStrong">{t(option.title)}</Text>
              <Text variant="label" tone="secondary">
                {t(option.description)}
              </Text>
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    padding: spacing.md,
  },
  selected: { borderColor: colors.action, backgroundColor: colors.actionMuted },
  copy: { flex: 1, gap: 2 },
  disabled: { opacity: 0.5 },
})
