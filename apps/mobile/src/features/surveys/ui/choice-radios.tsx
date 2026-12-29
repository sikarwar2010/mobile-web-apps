import { FieldLabel, FieldMessage, Icon, Text } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing, touchTarget } from "@/theme"
import { Pressable, StyleSheet, View } from "react-native"

export type ChoiceOption = { value: string; label: string }

/** All choices visible at once, for questions with two or three answers. */
export function ChoiceRadios({
  label,
  options,
  value,
  onChange,
  disabled,
  required,
  error,
  helper,
}: {
  label: string
  options: readonly ChoiceOption[]
  value: string | null
  onChange: (value: string) => void
  disabled?: boolean
  required?: boolean
  error?: string
  helper?: string
}) {
  const { t } = useI18n()
  return (
    <View style={styles.wrap}>
      <FieldLabel label={label} required={required} />
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={t(label)}>
        {options.map((option) => {
          const selected = value === option.value
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled: Boolean(disabled) }}
              disabled={disabled}
              onPress={() => onChange(option.value)}
              style={({ pressed }) => [
                styles.choice,
                error ? styles.error : null,
                selected && styles.selected,
                pressed && styles.pressed,
                disabled && styles.disabled,
              ]}
            >
              <Icon
                name={selected ? "radio-button-checked" : "radio-button-unchecked"}
                color={selected ? colors.primary : colors.textSecondary}
              />
              <Text variant={selected ? "bodyStrong" : "body"} style={styles.label}>
                {t(option.label)}
              </Text>
            </Pressable>
          )
        })}
      </View>
      <FieldMessage error={error} helper={helper} />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs + 2 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  choice: {
    minHeight: touchTarget,
    flexGrow: 1,
    flexBasis: 130,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  label: { flexShrink: 1 },
  selected: { borderColor: colors.primary, backgroundColor: colors.primaryMuted },
  error: { borderColor: colors.danger },
  pressed: { backgroundColor: colors.surfaceMuted },
  disabled: { opacity: 0.6 },
})
