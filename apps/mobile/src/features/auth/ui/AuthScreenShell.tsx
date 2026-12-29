import { Screen, Text } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { spacing, touchTarget } from "@/theme"
import type { ReactNode } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { BrandLogo } from "./BrandLogo"

/** Layout of every signed-out screen: logo, title, form, link to the other form, credits. */
export function AuthScreenShell({
  title,
  caption,
  children,
  footer,
}: {
  title: string
  caption: string
  children: ReactNode
  footer?: { prompt?: string; actionLabel: string; onPress: () => void }
}) {
  const { t, language, setLanguage } = useI18n()
  return (
    <Screen scroll keyboard>
      <View style={styles.body}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={language === "en" ? "हिन्दी में देखें" : "Show in English"}
          onPress={() => setLanguage(language === "en" ? "hi" : "en")}
          style={styles.language}
        >
          <Text variant="label" tone="action">
            {language === "en" ? "हिन्दी" : "English"}
          </Text>
        </Pressable>
        <BrandLogo />
        <View style={styles.intro}>
          <Text variant="title" accessibilityRole="header">
            {t(title)}
          </Text>
          <Text tone="secondary">{t(caption)}</Text>
        </View>
        <View style={styles.form}>{children}</View>
        {footer ? (
          <View style={styles.footer}>
            {footer.prompt ? <Text tone="secondary">{t(footer.prompt)}</Text> : null}
            <AuthLink label={footer.actionLabel} onPress={footer.onPress} />
          </View>
        ) : null}
        <Text variant="caption" tone="secondary" style={styles.credit}>
          Powered by RingerLabs Technologies
        </Text>
      </View>
    </Screen>
  )
}

export function AuthLink({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const { t } = useI18n()
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={styles.link}>
      <Text variant="bodyStrong" tone="action">
        {t(label)}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, gap: spacing.xl, width: "100%", maxWidth: 480, alignSelf: "center" },
  language: { alignSelf: "flex-end", minHeight: touchTarget, justifyContent: "center", paddingHorizontal: spacing.sm },
  intro: { gap: spacing.xs },
  form: { gap: spacing.lg },
  footer: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: spacing.xs },
  link: { minHeight: touchTarget, justifyContent: "center", paddingHorizontal: spacing.xs },
  credit: { textAlign: "center", marginTop: "auto" },
})
