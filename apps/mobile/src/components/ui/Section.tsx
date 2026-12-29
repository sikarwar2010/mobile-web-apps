import { useI18n } from "@/lib/i18n"
import { spacing, touchTarget } from "@/theme"
import type { ReactNode } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { Text } from "./Text"

export function Section({
  title,
  actionLabel,
  onAction,
  children,
}: {
  title: string
  actionLabel?: string
  onAction?: () => void
  children: ReactNode
}) {
  const { t } = useI18n()
  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text variant="bodyStrong" accessibilityRole="header" style={styles.title}>
          {t(title)}
        </Text>
        {actionLabel && onAction ? (
          <Pressable accessibilityRole="button" onPress={onAction} style={styles.action}>
            <Text variant="label" tone="action">
              {t(actionLabel)}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 28 },
  title: { flex: 1 },
  action: { minHeight: touchTarget, justifyContent: "center", paddingLeft: spacing.md, marginVertical: -spacing.sm },
})
