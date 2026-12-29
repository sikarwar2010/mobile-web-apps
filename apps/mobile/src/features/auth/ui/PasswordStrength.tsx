import { Text } from "@/components/ui"
import type { TextTone } from "@/components/ui/Text"
import { MIN_PASSWORD_LENGTH } from "@/features/auth/lib/clerk-errors"
import { useI18n } from "@/lib/i18n"
import { spacing } from "@/theme"
import { StyleSheet } from "react-native"

function strength(password: string): { text: string; tone: TextTone } {
  if (!password) return { text: "At least {min} characters", tone: "secondary" }
  if (password.length < MIN_PASSWORD_LENGTH)
    return { text: "Too short. Use at least {min} characters.", tone: "danger" }
  const kinds = [/[A-Za-z]/, /\d/, /[^A-Za-z0-9]/].filter((pattern) => pattern.test(password)).length
  const score = kinds + (password.length >= 12 ? 1 : 0)
  if (score >= 3) return { text: "Strong password", tone: "success" }
  if (score === 2) return { text: "Good password", tone: "secondary" }
  return { text: "Weak password. Add numbers or symbols.", tone: "warning" }
}

export function PasswordStrength({ password }: { password: string }) {
  const { t } = useI18n()
  const { text, tone } = strength(password)
  return (
    <Text variant="caption" tone={tone} style={styles.hint} accessibilityLiveRegion="polite">
      {t(text, { min: MIN_PASSWORD_LENGTH })}
    </Text>
  )
}

const styles = StyleSheet.create({ hint: { marginTop: -spacing.md } })
