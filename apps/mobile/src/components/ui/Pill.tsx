import { colors, radius, spacing } from "@/theme"
import { StyleSheet, View } from "react-native"
import { Icon, type IconName } from "./Icon"
import { Text } from "./Text"

export type StatusTone = "neutral" | "progress" | "success" | "warning" | "danger"

export const STATUS_TONES: Record<StatusTone, { bg: string; fg: string }> = {
  neutral: { bg: colors.surfaceMuted, fg: colors.textSecondary },
  progress: { bg: colors.actionMuted, fg: "#1D4ED8" },
  success: { bg: colors.successMuted, fg: colors.success },
  warning: { bg: colors.warningMuted, fg: colors.warning },
  danger: { bg: colors.dangerMuted, fg: colors.danger },
}

export function Pill({ label, tone = "neutral", icon }: { label: string; tone?: StatusTone; icon?: IconName }) {
  const palette = STATUS_TONES[tone]
  return (
    <View style={[styles.pill, { backgroundColor: palette.bg }]}>
      {icon ? <Icon name={icon} size={14} color={palette.fg} /> : null}
      <Text variant="caption" style={[styles.text, { color: palette.fg }]}>
        {label}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  text: { fontWeight: "600" },
})
