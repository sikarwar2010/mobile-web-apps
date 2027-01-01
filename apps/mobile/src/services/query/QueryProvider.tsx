import { isApiClientError } from "@/services/api/client"
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query"
import { useEffect, useState, type ReactNode } from "react"
import { AppState } from "react-native"
import { queryRetryDelayMs, shouldRetryQuery } from "../api/retry"

const failure = (error: unknown) => (isApiClientError(error) ? error : null)

function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // Queries run without a connection too, so their stored offline copy can be used.
      queries: {
        retry: (count, error) => shouldRetryQuery(count, failure(error)),
        retryDelay: (count, error) => queryRetryDelayMs(count, failure(error)),
        // Opening a screen again within this time shows its data without a request. Changes invalidate it at once.
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        networkMode: "always",
      },
      mutations: { retry: false, networkMode: "always" },
    },
  })
}

/**
 * Must wrap AppSessionProvider: the session owns clearing this cache on sign-out and Clerk user switch,
 * and every user-owned query key is scoped by Clerk userId.
 */
export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient)
  // Timed refetches, such as the unread badge, stop while the app is in the background.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => focusManager.setFocused(state === "active"))
    return () => subscription.remove()
  }, [])
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
