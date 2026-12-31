"use client"

import { useAuth } from "@clerk/nextjs"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { setApiTokenGetter } from "@/lib/api/client"
import { I18nProvider } from "@/lib/i18n/i18n-provider"

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  })
}

let browserQueryClient: QueryClient | undefined

function getQueryClient() {
  if (typeof window === "undefined") return makeQueryClient()
  if (!browserQueryClient) browserQueryClient = makeQueryClient()
  return browserQueryClient
}

function ApiTokenBridge() {
  const { getToken } = useAuth()

  useEffect(() => {
    setApiTokenGetter(async (options) => {
      try {
        return await getToken(options)
      } catch {
        return null
      }
    })
  }, [getToken])

  return null
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(getQueryClient)

  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <ApiTokenBridge />
        {children}
      </I18nProvider>
    </QueryClientProvider>
  )
}
