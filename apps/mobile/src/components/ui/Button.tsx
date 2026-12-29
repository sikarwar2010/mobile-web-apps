import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing, theme } from "@/theme"
import { ActivityIndicator, Pressable, StyleSheet, View, type PressableProps } from "react-native"
import { Icon, type IconName } from "./Icon"
import { Text } from "./Text"

type Variant = "primary" | "secondary" | "ghost" | "danger"

type Props = Omit<PressableProps, "children"> & {
  title: string
  loading?: boolean
  variant?: Variant
  icon?: IconName
}

const CONTENT_COLOR: Record<Variant, string> = {
  primary: colors.textInverse,
  secondary: colors.primary,
  ghost: colors.primary,
  danger: colors.textInverse,
}

export function Button({ title, loading = false, variant = "primary", icon, disabled, style, ...rest }: Props) {
  const { t } = useI18n()
  const isDisabled = disabled || loading
  const color = CONTENT_COLOR[variant]
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(title)}
      accessibilityState={{ disabled: Boolean(isDisabled), busy: loading }}
      disabled={isDisabled}
      style={(state) => [
        styles.base,
        styles[variant],
        state.pressed && !isDisabled && styles[`${variant}Pressed` as const],
        isDisabled && styles.disabled,
        typeof style === "function" ? style(state) : style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={color} />
      ) : (
        <View style={styles.content}>
          {icon ? <Icon name={icon} size={20} color={color} /> : null}
          <Text variant="bodyStrong" style={[styles.label, { color }]}>
            {t(title)}
          </Text>
        </View>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    minHeight: theme.controlHeight,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  content: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm },
  label: { textAlign: "center", flexShrink: 1 },
  primary: { backgroundColor: colors.primary },
  primaryPressed: { backgroundColor: colors.primaryPressed },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong },
  secondaryPressed: { backgroundColor: colors.surfaceMuted },
  ghost: { backgroundColor: "transparent" },
  ghostPressed: { backgroundColor: colors.surfaceMuted },
  danger: { backgroundColor: colors.danger },
  dangerPressed: { backgroundColor: colors.dangerPressed },
  disabled: { opacity: 0.5 },
})
