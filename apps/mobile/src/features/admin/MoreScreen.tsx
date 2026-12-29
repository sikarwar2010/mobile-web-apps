import { AppHeader, ListGroup, ListRow, Screen, Section, TAB_EDGES } from "@/components/ui"
import { SignOutRow } from "@/features/account/SignOutRow"
import { spacing } from "@/theme"
import { useRouter, type Href } from "expo-router"
import { ScrollView, StyleSheet } from "react-native"

const AREAS: { title: string; icon: "event" | "map" | "location-city" | "place"; href: Href }[] = [
  { title: "Assessment years", icon: "event", href: "/(app)/settings/assessment-years" },
  { title: "Districts", icon: "map", href: "/(app)/settings/districts" },
  { title: "Cities and towns (ULBs)", icon: "location-city", href: "/(app)/settings/ulbs" },
  { title: "Wards", icon: "place", href: "/(app)/settings/wards" },
]

export function MoreScreen() {
  const router = useRouter()
  return (
    <Screen padded={false} edges={TAB_EDGES}>
      <AppHeader title="More" />
      <ScrollView contentContainerStyle={styles.body}>
        <Section title="Areas and years">
          <ListGroup>
            {AREAS.map((item) => (
              <ListRow
                key={item.title}
                title={item.title}
                translateTitle
                icon={item.icon}
                onPress={() => router.push(item.href)}
              />
            ))}
          </ListGroup>
        </Section>
        <Section title="Survey form">
          <ListGroup>
            <ListRow
              title="Master data"
              translateTitle
              icon="list-alt"
              onPress={() => router.push("/(app)/settings/master-data")}
            />
          </ListGroup>
        </Section>
        <Section title="Account">
          <ListGroup>
            <ListRow title="Inbox" translateTitle icon="inbox" onPress={() => router.push("/(app)/inbox")} />
            <ListRow title="Profile" translateTitle icon="person" onPress={() => router.push("/(app)/profile")} />
            <SignOutRow />
          </ListGroup>
        </Section>
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({ body: { padding: spacing.lg, gap: spacing.xl } })
