import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing, touchTarget } from "@/theme"
import { Children, type ReactNode } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { Icon, type IconName } from "./Icon"
import { Text } from "./Text"

type RowProps = {
  title: string
  subtitle?: string | null
  meta?: string | null
  icon?: IconName
  right?: ReactNode
  onPress?: () => void
  /** Chrome labels are translated; data titles (names, IDs) are shown exactly as stored. */
  translateTitle?: boolean
  danger?: boolean
}

export function ListRow({ title, subtitle, meta, icon, right, onPress, translateTitle, danger }: RowProps) {
  const { t } = useI18n()
  const label = translateTitle ? t(title) : title
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={[label, subtitle, meta].filter(Boolean).join(", ")}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {icon ? <Icon name={icon} color={danger ? colors.danger : colors.primary} /> : null}
      <View style={styles.main}>
        <Text variant="bodyStrong" tone={danger ? "danger" : "default"} numberOfLines={2}>
          {label}
        </Text>
        {subtitle ? (
          <Text variant="caption" tone="secondary" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
        {meta ? (
          <Text variant="caption" tone="secondary" numberOfLines={5}>
            {meta}
          </Text>
        ) : null}
      </View>
      {right}
      {onPress && !danger ? <Icon name="chevron-right" /> : null}
    </Pressable>
  )
}

/** One bordered surface with hairline dividers, instead of a stack of separate cards. */
export function ListGroup({ children }: { children: ReactNode }) {
  const items = Children.toArray(children)
  return (
    <View style={styles.group}>
      {items.map((child, index) => (
        <View key={index} style={index > 0 ? styles.divider : undefined}>
          {child}
        </View>
      ))}
    </View>
  )
}

/** Label on the left, value on the right; wraps for long values and large fonts. */
export function DetailRow({ label, value }: { label: string; value: string | number | null | undefined }) {
  const { t } = useI18n()
  const shown = value === null || value === undefined || String(value).trim() === "" ? "—" : String(value)
  return (
    <View style={styles.detail}>
      <Text variant="caption" tone="secondary" style={styles.detailLabel}>
        {t(label)}
      </Text>
      <Text variant="body" style={styles.detailValue} selectable>
        {shown}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    minHeight: touchTarget + 8,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  pressed: { backgroundColor: colors.surfaceMuted },
  main: { flex: 1, gap: 2 },
  group: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: "hidden",
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  detail: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    columnGap: spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  detailLabel: { flexGrow: 1, flexBasis: 110, lineHeight: 24 },
  detailValue: { flexGrow: 2, flexBasis: 150, textAlign: "right" },
})
