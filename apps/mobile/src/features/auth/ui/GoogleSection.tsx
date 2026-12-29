import { Button, Text } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { colors, spacing } from "@/theme"
import { StyleSheet, View } from "react-native"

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
  return (
    <>
      <View style={styles.row}>
        <View style={styles.line} />
        <Text variant="caption" tone="secondary">
          {t("or")}
        </Text>
        <View style={styles.line} />
      </View>
      <Button
        title="Continue with Google"
        variant="secondary"
        loading={loading}
        disabled={disabled}
        onPress={onPress}
      />
    </>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  line: { flex: 1, height: 1, backgroundColor: colors.border },
})
