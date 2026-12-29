import { tabIcon, useTabBarOptions } from "@/components/ui/tab-options"
import { WithProfile } from "@/features/auth/session/WithProfile"
import { useI18n } from "@/lib/i18n"
import { Tabs } from "expo-router"

export default function AdminTabsLayout() {
  const { t } = useI18n()
  const tabBarOptions = useTabBarOptions()
  return (
    <WithProfile home="/(app)/admin">
      {() => (
        <Tabs screenOptions={tabBarOptions}>
          <Tabs.Screen name="index" options={{ title: t("Home"), tabBarIcon: tabIcon("home") }} />
          <Tabs.Screen name="approvals" options={{ title: t("Approvals"), tabBarIcon: tabIcon("how-to-reg") }} />
          <Tabs.Screen name="users" options={{ title: t("Users"), tabBarIcon: tabIcon("groups") }} />
          <Tabs.Screen name="reports" options={{ title: t("Reports"), tabBarIcon: tabIcon("bar-chart") }} />
          <Tabs.Screen name="more" options={{ title: t("More"), tabBarIcon: tabIcon("menu") }} />
        </Tabs>
      )}
    </WithProfile>
  )
}
