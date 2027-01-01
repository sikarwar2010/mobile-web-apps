import { Text } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing, theme } from "@/theme"
import { Image } from "expo-image"
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native"

const LABEL = "Continue with Google"

/** Colours and logo follow Google's sign-in branding rules (light button), so they are not theme tokens. */
export function GoogleSection({
  loading,
  disabled,
  onPress,
}: {
  loading: boolean
  disabled: boolean
  onPress: () => void
}) {
  const { t } = useI18n()
  const blocked = loading || disabled
  return (
    <>
      <View style={styles.row}>
        <View style={styles.line} />
        <Text variant="caption" tone="secondary">
          {t("or")}
        </Text>
        <View style={styles.line} />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(LABEL)}
        accessibilityState={{ disabled: blocked, busy: loading }}
        disabled={blocked}
        onPress={onPress}
        style={({ pressed }) => [styles.button, pressed && styles.pressed, blocked && styles.disabled]}
      >
        {loading ? (
          <ActivityIndicator color="#1F1F1F" />
        ) : (
          <Image source={require("../../../../assets/images/google-g.png")} style={styles.logo} accessible={false} />
        )}
        <Text variant="bodyStrong" style={styles.label}>
          {t(LABEL)}
        </Text>
      </Pressable>
    </>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  line: { flex: 1, height: 1, backgroundColor: colors.border },
  button: {
    minHeight: theme.controlHeight,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "#747775",
    backgroundColor: "#FFFFFF",
  },
  pressed: { backgroundColor: "#F2F2F2" },
  disabled: { opacity: 0.5 },
  logo: { width: 20, height: 20 },
  label: { color: "#1F1F1F", flexShrink: 1, textAlign: "center" },
})
