import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing, theme, typography } from "@/theme"
import { useState } from "react"
import { StyleSheet, TextInput, View, type TextInputProps } from "react-native"
import { FieldLabel, FieldMessage } from "./FieldLabel"

type Props = TextInputProps & {
  label: string
  error?: string
  required?: boolean
  helper?: string
}

export function TextField({
  label,
  error,
  required,
  helper,
  style,
  accessibilityLabel,
  placeholder,
  editable = true,
  onFocus,
  onBlur,
  ...rest
}: Props) {
  const { t } = useI18n()
  const [focused, setFocused] = useState(false)
  return (
    <View style={styles.wrap}>
      <FieldLabel label={label} required={required} />
      <TextInput
        placeholderTextColor={colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={accessibilityLabel ?? `${t(label)}${required ? `, ${t("required")}` : ""}`}
        placeholder={placeholder ? t(placeholder) : undefined}
        {...rest}
        editable={editable}
        onFocus={(event) => {
          setFocused(true)
          onFocus?.(event)
        }}
        onBlur={(event) => {
          setFocused(false)
          onBlur?.(event)
        }}
        style={[
          styles.input,
          rest.multiline && styles.multiline,
          !editable && styles.readOnly,
          focused && styles.focused,
          error ? styles.error : null,
          style,
        ]}
      />
      <FieldMessage error={error} helper={helper} />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs + 2 },
  input: {
    minHeight: theme.controlHeight,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: typography.body.fontSize,
  },
  multiline: { minHeight: 104, textAlignVertical: "top", paddingTop: spacing.md },
  readOnly: { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
  focused: { borderColor: colors.action },
  error: { borderColor: colors.danger },
})
