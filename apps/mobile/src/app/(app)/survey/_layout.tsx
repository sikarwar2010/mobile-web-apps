import { Icon } from "@/components/ui"
import { useUnreadNotificationCount } from "@/features/inbox/use-notifications"
import { tabIcon, useTabBarOptions } from "@/components/ui/tab-options"
import { WithProfile } from "@/features/auth/session/WithProfile"
import { useOfflineReferenceData } from "@/features/surveys/hooks/queries"
import { useOfflineCatalogs } from "@/features/surveys/hooks/use-catalog"
import { surveyAssignments } from "@/features/surveys/lib/assignments"
import { useI18n } from "@/lib/i18n"
import { colors, radius } from "@/theme"
import { primaryRoleName, type AuthenticatedProfile } from "@/types/user"
import { Tabs, useRouter } from "expo-router"
import { StyleSheet, View } from "react-native"

/** Surveyors: Home, Surveys, New survey, Inbox, Profile. Supervisors: Home, Reviews, Team, Inbox, Profile. */
export default function SurveyTabsLayout() {
  const { t } = useI18n()
  const tabBarOptions = useTabBarOptions()
  const router = useRouter()
  const unread = useUnreadNotificationCount()
  const unreadCount = unread.data ?? 0
  return (
    <WithProfile home="/(app)/survey">
      {(profile) => {
        const surveyor = primaryRoleName(profile) === "SURVEYOR"
        const surveyorOnly = surveyor ? {} : { href: null }
        const supervisorOnly = surveyor ? { href: null } : {}
        return (
          <>
            {surveyor ? <OfflineReferenceData profile={profile} /> : null}
            <Tabs screenOptions={tabBarOptions}>
              <Tabs.Screen name="index" options={{ title: t("Home"), tabBarIcon: tabIcon("home") }} />
              <Tabs.Screen
                name="surveys"
                options={{ title: t("Surveys"), tabBarIcon: tabIcon("list-alt"), ...surveyorOnly }}
              />
              <Tabs.Screen
                name="new"
                options={{
                  title: t("New"),
                  tabBarAccessibilityLabel: t("New survey"),
                  tabBarIcon: () => (
                    <View style={styles.newIcon}>
                      <Icon name="add" size={26} color={colors.textInverse} />
                    </View>
                  ),
                  ...surveyorOnly,
                }}
                listeners={{
                  tabPress: (event) => {
                    event.preventDefault()
                    router.push("/(app)/surveys/new")
                  },
                }}
              />
              <Tabs.Screen
                name="reviews"
                options={{ title: t("Reviews"), tabBarIcon: tabIcon("fact-check"), ...supervisorOnly }}
              />
              <Tabs.Screen
                name="team"
                options={{ title: t("Team"), tabBarIcon: tabIcon("groups"), ...supervisorOnly }}
              />
              <Tabs.Screen
                name="inbox"
                options={{
                  title: t("Inbox"),
                  tabBarIcon: tabIcon("inbox"),
                  tabBarBadge: unreadCount > 99 ? "99+" : unreadCount > 0 ? unreadCount : undefined,
                }}
              />
              <Tabs.Screen name="profile" options={{ title: t("Profile"), tabBarIcon: tabIcon("person") }} />
            </Tabs>
          </>
        )
      }}
    </WithProfile>
  )
}

function OfflineReferenceData({ profile }: { profile: AuthenticatedProfile }) {
  useOfflineReferenceData([...new Set(surveyAssignments(profile).map((item) => item.ulbId))])
  useOfflineCatalogs()
  return null
}

const styles = StyleSheet.create({
  newIcon: {
    width: 44,
    height: 30,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
  },
})
