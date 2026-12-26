import { colors, radius, spacing, theme, typography } from "@/theme";
import { StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { Text } from "./Text";

type Props = TextInputProps & {
  label: string;
  error?: string;
  required?: boolean;
};

export function TextField({ label, error, required, style, accessibilityLabel, ...rest }: Props) {
  const showLabel = label.trim().length > 0;
  return (
    <View style={styles.wrap}>
      {showLabel ? (
        <Text variant="label" style={styles.label}>
          {label}
          {required ? <Text tone="danger"> *</Text> : null}
        </Text>
      ) : null}
      <TextInput
        placeholderTextColor={colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={accessibilityLabel ?? (required ? `${label} required` : label)}
        {...rest}
        style={[styles.input, error ? styles.inputError : null, style]}
      />
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
  },
  label: {
    color: colors.text,
  },
  input: {
    minHeight: theme.controlHeight,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: typography.body.fontSize,
  },
  inputError: {
    borderColor: colors.danger,
  },
});
