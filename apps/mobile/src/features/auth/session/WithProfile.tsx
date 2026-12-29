import { useAppSession } from "@/features/auth/session/AppSessionProvider"
import { resolveAppHomeHref, type AppHomeHref, type AuthenticatedProfile } from "@/types/user"
import { Redirect } from "expo-router"
import type { ReactNode } from "react"

/**
 * Renders a signed-in screen with its profile. Everyone else goes to `/`, which picks the right place.
 * This only keeps people off screens they cannot use: the API authorizes every request itself.
 */
export function WithProfile({
  home,
  permission,
  children,
}: {
  home?: AppHomeHref
  permission?: string
  children: (profile: AuthenticatedProfile) => ReactNode
}) {
  const { state } = useAppSession()
  if (state.status !== "ready") return <Redirect href="/" />
  const { profile } = state
  if (home && resolveAppHomeHref(profile) !== home) return <Redirect href="/" />
  if (permission && !profile.permissions.includes(permission)) return <Redirect href="/" />
  return children(profile)
}
