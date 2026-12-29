import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing, theme, touchTarget, typography } from "@/theme"
import { useState } from "react"
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from "react-native"
import { FieldLabel, FieldMessage } from "./FieldLabel"
import { Icon } from "./Icon"

type Props = Omit<TextInputProps, "secureTextEntry"> & {
  label: string
  error?: string
  required?: boolean
}

/** Password field with a show/hide toggle. */
export function PasswordInput({ label, error, required, style, editable = true, placeholder, ...rest }: Props) {
  const { t } = useI18n()
  const [visible, setVisible] = useState(false)
  return (
    <View style={styles.wrap}>
      <FieldLabel label={label} required={required} />
      <View style={[styles.row, error ? styles.rowError : null]}>
        <TextInput
          placeholderTextColor={colors.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          editable={editable}
          secureTextEntry={!visible}
          accessibilityLabel={t(label)}
          placeholder={placeholder ? t(placeholder) : undefined}
          {...rest}
          style={[styles.input, style]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(visible ? "Hide password" : "Show password")}
          disabled={!editable}
          onPress={() => setVisible((value) => !value)}
          style={styles.toggle}
        >
          <Icon name={visible ? "visibility-off" : "visibility"} color={colors.textSecondary} />
        </Pressable>
      </View>
      <FieldMessage error={error} />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs + 2 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: theme.controlHeight,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingLeft: spacing.md,
  },
  rowError: { borderColor: colors.danger },
  input: {
    flex: 1,
    minHeight: theme.controlHeight,
    paddingVertical: spacing.sm,
    color: colors.text,
    fontSize: typography.body.fontSize,
  },
  toggle: { width: touchTarget, height: touchTarget, alignItems: "center", justifyContent: "center" },
})
