import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing, touchTarget } from "@/theme"
import { Pressable, ScrollView, StyleSheet, View } from "react-native"
import { Text } from "./Text"

export type FilterOption<T extends string> = { id: T; label: string; count?: number }

export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly FilterOption<T>[]
  value: T
  onChange: (next: T) => void
  /** Names the group for screen readers. */
  label: string
}) {
  const { t } = useI18n()
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={t(label)}
      contentContainerStyle={styles.row}
      style={styles.scroll}
    >
      {options.map((option) => {
        const selected = option.id === value
        return (
          <Pressable
            key={option.id}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.id)}
            style={styles.hit}
          >
            <View style={[styles.chip, selected && styles.selected]}>
              <Text variant="label" tone={selected ? "inverse" : "default"}>
                {t(option.label)}
                {option.count === undefined ? "" : ` ${option.count}`}
              </Text>
            </View>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  row: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  hit: { minHeight: touchTarget, justifyContent: "center" },
  chip: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  selected: { backgroundColor: colors.primary, borderColor: colors.primary },
})
