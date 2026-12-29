import { Button, DetailRow, ListGroup, Notice, Screen, Section, Text } from "@/components/ui"
import { useAppSession } from "@/features/auth/session/AppSessionProvider"
import { BrandLogo } from "@/features/auth/ui/BrandLogo"
import { RoleRequestPicker } from "@/features/auth/ui/RoleRequestPicker"
import { formatDateTime } from "@/lib/format-date"
import { useAction } from "@/lib/hooks/use-action"
import { useI18n } from "@/lib/i18n"
import { spacing } from "@/theme"
import { roleDisplayName } from "@/types/user"
import { Redirect } from "expo-router"
import { StyleSheet, View } from "react-native"

export default function PendingScreen() {
  const { t } = useI18n()
  const { state, refresh, signOut, submitRequestedRole } = useAppSession()
  const check = useAction()
  const role = useAction()
  if (state.status !== "pending") return <Redirect href="/" />
  const { profile } = state
  return (
    <Screen scroll>
      <View style={styles.body}>
        <BrandLogo />
        <View style={styles.intro}>
          <Text variant="title" accessibilityRole="header" style={styles.center}>
            {t("Waiting for approval")}
          </Text>
          <Text tone="secondary" style={styles.center}>
            {t("An administrator will check your request and assign your role and area. The app then opens by itself.")}
          </Text>
        </View>
        <ListGroup>
          <DetailRow label="Name" value={profile.fullName} />
          <DetailRow label="Email" value={profile.email} />
          <DetailRow
            label="Requested role"
            value={profile.requestedRole ? t(roleDisplayName(profile.requestedRole)) : t("Not chosen yet")}
          />
          <DetailRow label="Joined" value={formatDateTime(profile.createdAt)} />
        </ListGroup>
        {profile.requestedRole ? null : (
          <Section title="Choose the role you need">
            <RoleRequestPicker
              value={null}
              disabled={role.busy}
              onChange={(next) => void role.run(() => submitRequestedRole(next))}
            />
            {role.error ? <Notice tone="danger" message={role.error} /> : null}
          </Section>
        )}
        <View style={styles.actions}>
          <Button title="Check status" loading={check.busy} onPress={() => void check.run(refresh)} />
          <Button title="Sign out" variant="secondary" onPress={() => void signOut()} />
        </View>
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, justifyContent: "center", gap: spacing.xl },
  intro: { gap: spacing.sm },
  center: { textAlign: "center" },
  actions: { gap: spacing.md },
})
