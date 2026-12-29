import { colors, typography } from "@/theme"
import type { Tabs } from "expo-router"
import type { ComponentProps } from "react"
import { useWindowDimensions } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Icon, type IconName } from "./Icon"

type ScreenOptions = Exclude<ComponentProps<typeof Tabs>["screenOptions"], ((...args: never[]) => unknown) | undefined>

const BAR_HEIGHT = 50
const LABEL_SIZE = 12
// Five labels stop fitting side by side above this.
const MAX_LABEL_SCALE = 1.3

const TAB_BAR_OPTIONS: ScreenOptions = {
  headerShown: false,
  tabBarActiveTintColor: colors.primary,
  tabBarInactiveTintColor: colors.textSecondary,
  tabBarHideOnKeyboard: true,
  sceneStyle: { backgroundColor: colors.background },
}

/** Tab bar options whose height follows the phone's text size, so labels are never cut off. */
export function useTabBarOptions(): ScreenOptions {
  const { fontScale } = useWindowDimensions()
  const { bottom } = useSafeAreaInsets()
  const scale = Math.min(Math.max(fontScale, 1), MAX_LABEL_SCALE)
  return {
    ...TAB_BAR_OPTIONS,
    tabBarStyle: {
      backgroundColor: colors.surface,
      borderTopColor: colors.border,
      height: BAR_HEIGHT + bottom + Math.ceil(LABEL_SIZE * 1.6 * (scale - 1)),
    },
    tabBarLabelStyle: {
      fontSize: (LABEL_SIZE * scale) / Math.max(fontScale, 1),
      fontWeight: typography.label.fontWeight,
    },
  }
}

export function tabIcon(name: IconName) {
  return function TabIcon({ color }: { color: unknown }) {
    return <Icon name={name} size={24} color={String(color)} />
  }
}
