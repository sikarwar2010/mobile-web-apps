import { AppHeader, DetailRow, ListGroup, Screen, Text } from "@/components/ui"
import { BrandLogo } from "@/features/auth/ui/BrandLogo"
import { useI18n } from "@/lib/i18n"
import { spacing } from "@/theme"
import Constants from "expo-constants"
import { ScrollView, StyleSheet, View } from "react-native"

export function AboutScreen({ onBack }: { onBack: () => void }) {
  const { t } = useI18n()
  return (
    <Screen padded={false}>
      <AppHeader title="About this app" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.brand}>
          <BrandLogo />
          <Text variant="body" style={styles.center}>
            {t("Municipal property survey app for surveyors, supervisors and administrators.")}
          </Text>
        </View>
        <ListGroup>
          <DetailRow label="Version" value={Constants.expoConfig?.version} />
          <DetailRow label="Product" value="Ringerlabs Survey GIS Application" />
          <DetailRow label="Developed by" value="RingerLabs Technologies" />
          <DetailRow label="Website" value="www.ringerlabs.com" />
        </ListGroup>
        <Text variant="caption" tone="secondary" style={styles.center}>
          Powered by RingerLabs Technologies
        </Text>
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  body: { padding: spacing.lg, gap: spacing.xl },
  brand: { alignItems: "center", gap: spacing.lg, paddingVertical: spacing.xl },
  center: { textAlign: "center" },
})
