import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing } from "@/theme"
import type { ReactNode } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { STATUS_TONES, type StatusTone } from "./Pill"
import { Text } from "./Text"

export function StatTile({
  label,
  value,
  tone = "neutral",
  onPress,
}: {
  label: string
  value: number | string
  tone?: StatusTone
  onPress?: () => void
}) {
  const { t } = useI18n()
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={`${t(label)}: ${value}`}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
    >
      <Text variant="title" style={tone === "neutral" || value === 0 ? undefined : { color: STATUS_TONES[tone].fg }}>
        {String(value)}
      </Text>
      <Text variant="caption" tone="secondary">
        {t(label)}
      </Text>
    </Pressable>
  )
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <View style={styles.grid}>{children}</View>
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  tile: {
    flexGrow: 1,
    flexBasis: "46%",
    minHeight: 76,
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pressed: { backgroundColor: colors.surfaceMuted },
})
