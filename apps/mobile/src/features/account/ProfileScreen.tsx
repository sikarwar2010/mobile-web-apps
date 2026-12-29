import { AppHeader, DetailRow, ListGroup, ListRow, Screen, Section, TAB_EDGES } from "@/components/ui"
import { ChoiceRadios } from "@/features/surveys/ui/choice-radios"
import { SyncCard } from "@/features/surveys/ui/SyncCard"
import { surveyAssignments } from "@/features/surveys/lib/assignments"
import { useSync } from "@/features/surveys/offline/SyncProvider"
import { formatDateTime } from "@/lib/format-date"
import { useI18n } from "@/lib/i18n"
import { spacing } from "@/theme"
import { primaryRoleName, roleDisplayName, type AuthenticatedProfile } from "@/types/user"
import { useRouter } from "expo-router"
import { ScrollView, StyleSheet } from "react-native"
import { SignOutRow } from "./SignOutRow"

const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "hi", label: "हिन्दी" },
]

export function ProfileScreen({ profile, onBack }: { profile: AuthenticatedProfile; onBack?: () => void }) {
  const { t, language, setLanguage } = useI18n()
  const router = useRouter()
  const { lastSyncedAt } = useSync()
  const role = primaryRoleName(profile)
  const assignments = surveyAssignments(profile)
  return (
    <Screen padded={false} edges={onBack ? undefined : TAB_EDGES}>
      <AppHeader title="Profile" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.body}>
        <Section title="Account">
          <ListGroup>
            <DetailRow label="Name" value={profile.fullName} />
            <DetailRow label="Role" value={role ? t(roleDisplayName(role)) : null} />
            <DetailRow label="Email" value={profile.email} />
            <DetailRow label="Mobile number" value={profile.phone} />
          </ListGroup>
        </Section>
        {assignments.length > 0 ? (
          <Section title="Assigned area">
            <ListGroup>
              {assignments.map((item) => (
                <ListRow key={item.key} icon="place" title={item.ulbName} subtitle={item.wardLabel ?? t("All wards")} />
              ))}
            </ListGroup>
          </Section>
        ) : null}
        <Section title="Sync">
          <SyncCard showWhenSynced />
          {lastSyncedAt ? (
            <ListGroup>
              <DetailRow label="Last synced" value={formatDateTime(new Date(lastSyncedAt).toISOString())} />
            </ListGroup>
          ) : null}
        </Section>
        <ChoiceRadios
          label="Language"
          options={LANGUAGES}
          value={language}
          onChange={(next) => setLanguage(next === "hi" ? "hi" : "en")}
        />
        <ListGroup>
          <ListRow
            title="About this app"
            translateTitle
            icon="info-outline"
            onPress={() => router.push("/(app)/about")}
          />
          <SignOutRow />
        </ListGroup>
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({ body: { padding: spacing.lg, gap: spacing.xl } })
