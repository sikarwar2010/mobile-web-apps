import { Screen, StatusView } from "@/components/ui"
import { AppSessionProvider, useAppSession } from "@/features/auth/session/AppSessionProvider"
import { getClerkPublishableKey, getMobileConfigIssue } from "@/lib/env"
import { I18nProvider } from "@/lib/i18n"
import { NetworkProvider } from "@/lib/network/NetworkProvider"
import { ClerkProvider } from "@/services/auth/clerk-provider"
import { QueryProvider } from "@/services/query/QueryProvider"
import { colors } from "@/theme"
import { resourceCache } from "@clerk/expo/resource-cache"
import { tokenCache } from "@clerk/expo/token-cache"
import { Stack } from "expo-router"
import * as SplashScreen from "expo-splash-screen"
import { StatusBar } from "expo-status-bar"
import { useEffect, type ReactNode } from "react"
import { StyleSheet } from "react-native"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import { SafeAreaProvider } from "react-native-safe-area-context"

SplashScreen.preventAutoHideAsync().catch(() => {
  // Splash may already be hidden in fast refresh.
})

const hideSplash = () => void SplashScreen.hideAsync().catch(() => undefined)

/** After this long the app's own loading screen takes over, so a slow connection never looks frozen. */
const SPLASH_LIMIT_MS = 4_000

/** Keeps the native splash up until the first real screen is known, so no loading screen flashes in between. */
function SplashGate({ children }: { children: ReactNode }) {
  const { state } = useAppSession()
  const settled = state.status !== "booting" && state.status !== "loading_profile"
  useEffect(() => {
    if (settled) {
      hideSplash()
      return
    }
    const timer = setTimeout(hideSplash, SPLASH_LIMIT_MS)
    return () => clearTimeout(timer)
  }, [settled])
  return children
}

function MissingConfiguration({ code }: { code: string | null }) {
  useEffect(hideSplash, [])
  if (__DEV__) {
    console.error(
      `Mobile configuration is invalid${code ? ` (${code})` : ""}. See apps/mobile/.env.example.`
    )
  }
  return (
    <Screen>
      <StatusView
        variant="error"
        title="This app is not set up correctly"
        description={
          code
            ? `Install the latest version, or contact your administrator. ${code}`
            : "Install the latest version, or contact your administrator."
        }
      />
    </Screen>
  )
}

export default function RootLayout() {
  const publishableKey = getClerkPublishableKey()
  const configIssue = getMobileConfigIssue()
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <I18nProvider>
          <StatusBar style="dark" />
          {publishableKey && !configIssue ? (
            <NetworkProvider>
              <ClerkProvider
                publishableKey={publishableKey}
                tokenCache={tokenCache}
                __experimental_resourceCache={resourceCache}
              >
                <QueryProvider>
                  <AppSessionProvider>
                    <SplashGate>
                      <Stack
                        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}
                      />
                    </SplashGate>
                  </AppSessionProvider>
                </QueryProvider>
              </ClerkProvider>
            </NetworkProvider>
          ) : (
            <MissingConfiguration code={configIssue?.code ?? "CFG_CLERK_MISSING"} />
          )}
        </I18nProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}

const styles = StyleSheet.create({ root: { flex: 1 } })
