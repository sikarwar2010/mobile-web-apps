import { useI18n } from "@/lib/i18n"
import { useOnline } from "@/lib/network/NetworkProvider"
import { colors, spacing, touchTarget } from "@/theme"
import type { ReactNode } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { Icon, type IconName } from "./Icon"
import { Text } from "./Text"

type Props = {
  title: string
  subtitle?: string | null
  onBack?: () => void
  right?: ReactNode
}

export function AppHeader({ title, subtitle, onBack, right }: Props) {
  const { t } = useI18n()
  const online = useOnline()
  return (
    <View>
      <View style={styles.bar}>
        {onBack ? <IconButton icon="arrow-back" label="Back" onPress={onBack} /> : null}
        <View style={[styles.titles, !onBack && styles.inset]}>
          <Text variant="heading" numberOfLines={1} accessibilityRole="header">
            {t(title)}
          </Text>
          {subtitle ? (
            <Text variant="caption" tone="secondary" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right}
      </View>
      {online ? null : (
        <View style={styles.offline} accessibilityLiveRegion="polite">
          <Icon name="cloud-off" size={16} color={colors.warning} />
          <Text variant="caption" tone="warning" style={styles.offlineText}>
            {t("You are offline. Showing saved data.")}
          </Text>
        </View>
      )}
    </View>
  )
}

export function IconButton({
  icon,
  label,
  onPress,
  color = colors.primary,
  disabled,
}: {
  icon: IconName
  label: string
  onPress: () => void
  color?: string
  disabled?: boolean
}) {
  const { t } = useI18n()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(label)}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <Icon name={icon} size={24} color={color} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  bar: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.xs,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  titles: { flex: 1, paddingVertical: spacing.xs, paddingHorizontal: spacing.xs },
  inset: { paddingLeft: spacing.md },
  offline: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: colors.warningMuted,
  },
  offlineText: { flex: 1 },
  iconButton: {
    width: touchTarget,
    height: touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
  },
  pressed: { backgroundColor: colors.surfaceMuted },
  disabled: { opacity: 0.4 },
})
