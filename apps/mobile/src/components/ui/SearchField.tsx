import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing, theme, typography } from "@/theme"
import { StyleSheet, TextInput, View } from "react-native"
import { IconButton } from "./AppHeader"
import { Icon } from "./Icon"

export function SearchField({
  value,
  onChangeText,
  placeholder,
}: {
  value: string
  onChangeText: (text: string) => void
  placeholder: string
}) {
  const { t } = useI18n()
  return (
    <View style={styles.wrap}>
      <Icon name="search" />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={t(placeholder)}
        placeholderTextColor={colors.textSecondary}
        accessibilityLabel={t(placeholder)}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        style={styles.input}
      />
      {value ? (
        <IconButton icon="close" label="Clear search" color={colors.textSecondary} onPress={() => onChangeText("")} />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    minHeight: theme.controlHeight,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  input: {
    flex: 1,
    minHeight: theme.controlHeight,
    paddingHorizontal: spacing.sm,
    color: colors.text,
    fontSize: typography.body.fontSize,
  },
})
