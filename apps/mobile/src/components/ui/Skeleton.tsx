import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing } from "@/theme"
import { useEffect } from "react"
import { StyleSheet, View } from "react-native"
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated"

/** Placeholder rows shaped like the list they stand in for. Still when the device asks for reduced motion. */
export function SkeletonList({ rows = 4 }: { rows?: number }) {
  const { t } = useI18n()
  const reduced = useReducedMotion()
  const opacity = useSharedValue(1)
  useEffect(() => {
    if (!reduced) opacity.value = withRepeat(withTiming(0.5, { duration: 800 }), -1, true)
  }, [opacity, reduced])
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return (
    <Animated.View style={[styles.wrap, animated]} accessibilityRole="progressbar" accessibilityLabel={t("Loading…")}>
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={styles.row}>
          <View style={[styles.bar, styles.wide]} />
          <View style={[styles.bar, styles.narrow]} />
        </View>
      ))}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  row: {
    height: 76,
    justifyContent: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  bar: { height: 12, borderRadius: radius.sm, backgroundColor: colors.border },
  wide: { width: "60%" },
  narrow: { width: "38%" },
})
