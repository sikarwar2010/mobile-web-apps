import { resolveAppHomeHref } from "@/types/user"
import { Redirect } from "expo-router"
import { useAppSession } from "./AppSessionProvider"
import { SessionGate } from "./SessionGate"

/**
 * Sends every visitor to the one place that fits their session.
 * Both `/` routes (`app/index` and `app/(app)/index`) render it, so it must never redirect to `/` itself:
 * inside the signed-in stack that resolves to the same screen again and loops.
 */
export function HomeRedirect() {
  const { state } = useAppSession()
  switch (state.status) {
    case "signed_out":
      return <Redirect href="/(auth)/sign-in" />
    case "disabled":
      return <Redirect href="/(app)/disabled" />
    case "pending":
      return <Redirect href="/(app)/pending" />
    case "ready":
      return <Redirect href={resolveAppHomeHref(state.profile) ?? "/(app)/pending"} />
    default:
      return <SessionGate state={state} />
  }
}
