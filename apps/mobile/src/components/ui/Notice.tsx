import { useI18n } from "@/lib/i18n"
import { radius, spacing } from "@/theme"
import type { ReactNode } from "react"
import { StyleSheet, View } from "react-native"
import { Button } from "./Button"
import { Icon, type IconName } from "./Icon"
import { STATUS_TONES, type StatusTone } from "./Pill"
import { Text } from "./Text"

const ICONS: Record<StatusTone, IconName> = {
  neutral: "info-outline",
  progress: "info-outline",
  success: "check-circle-outline",
  warning: "warning-amber",
  danger: "error-outline",
}

/** Inline message for errors, warnings and confirmations inside a screen. */
export function Notice({
  tone,
  title,
  message,
  actionLabel,
  onAction,
  children,
}: {
  tone: StatusTone
  title?: string
  message?: string
  actionLabel?: string
  onAction?: () => void
  children?: ReactNode
}) {
  const { t } = useI18n()
  const palette = STATUS_TONES[tone]
  return (
    <View
      style={[styles.box, { backgroundColor: palette.bg }]}
      accessibilityRole={tone === "danger" || tone === "warning" ? "alert" : undefined}
      accessibilityLiveRegion="polite"
    >
      <View style={styles.row}>
        <Icon name={ICONS[tone]} size={20} color={palette.fg} />
        <View style={styles.copy}>
          {title ? (
            <Text variant="label" style={{ color: palette.fg, fontWeight: "600" }}>
              {t(title)}
            </Text>
          ) : null}
          {message ? <Text variant="label">{t(message)}</Text> : null}
          {children}
        </View>
      </View>
      {actionLabel && onAction ? <Button title={actionLabel} variant="secondary" onPress={onAction} /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  box: { gap: spacing.md, padding: spacing.md, borderRadius: radius.md },
  row: { flexDirection: "row", gap: spacing.sm },
  copy: { flex: 1, gap: 2 },
})
