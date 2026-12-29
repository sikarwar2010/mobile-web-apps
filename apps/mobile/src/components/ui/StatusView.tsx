import { useI18n } from "@/lib/i18n"
import { colors, spacing } from "@/theme"
import { Image } from "expo-image"
import { ActivityIndicator, StyleSheet, View } from "react-native"
import { Button } from "./Button"
import { Icon, type IconName } from "./Icon"
import { Text } from "./Text"

type Variant = "loading" | "error" | "pending" | "disabled" | "empty"

type Props = {
  variant: Variant
  title: string
  description?: string
  icon?: IconName
  actionLabel?: string
  onAction?: () => void
  secondaryLabel?: string
  onSecondary?: () => void
}

const ICONS: Record<Exclude<Variant, "loading">, { name: IconName; color: string }> = {
  error: { name: "error-outline", color: colors.danger },
  pending: { name: "hourglass-empty", color: colors.warning },
  disabled: { name: "block", color: colors.danger },
  empty: { name: "inbox", color: colors.textSecondary },
}

/** Full-area state: loading, empty, failed, waiting for approval, disabled. */
export function StatusView({
  variant,
  title,
  description,
  icon,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
}: Props) {
  const { t } = useI18n()
  return (
    <View style={styles.wrap} accessibilityLiveRegion="polite">
      {variant === "loading" ? (
        <View style={styles.brand}>
          <Image
            source={require("../../../assets/logo.png")}
            style={styles.logo}
            contentFit="contain"
            accessibilityLabel="SDV EduTech"
          />
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      ) : (
        <Icon name={icon ?? ICONS[variant].name} size={44} color={ICONS[variant].color} />
      )}
      <Text variant="heading" style={styles.title}>
        {t(title)}
      </Text>
      {description ? (
        <Text variant="body" tone="secondary" style={styles.description}>
          {t(description)}
        </Text>
      ) : null}
      {onAction || onSecondary ? (
        <View style={styles.actions}>
          {actionLabel && onAction ? <Button title={actionLabel} onPress={onAction} /> : null}
          {secondaryLabel && onSecondary ? (
            <Button title={secondaryLabel} variant="secondary" onPress={onSecondary} />
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md,
    padding: spacing.xl,
  },
  brand: { alignItems: "center", gap: spacing.lg, marginBottom: spacing.sm },
  logo: { width: 200, height: 72 },
  title: { textAlign: "center" },
  description: { textAlign: "center", maxWidth: 340 },
  actions: { width: "100%", maxWidth: 360, gap: spacing.md, marginTop: spacing.sm },
})
