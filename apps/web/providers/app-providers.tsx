"use client"

import { useAuth } from "@clerk/nextjs"
import { QueryClientProvider } from "@tanstack/react-query"
import { useEffect } from "react"
import { setApiTokenGetter } from "@/lib/api/client"
import { createQueryClientStore } from "@/lib/api/query-client"
import { I18nProvider } from "@/lib/i18n/i18n-provider"

const browserClientFor = createQueryClientStore()

function queryClientFor(userId: string | null) {
  // The server handles many people at once, so nothing may be kept between requests there.
  return typeof window === "undefined" ? createQueryClientStore()(userId) : browserClientFor(userId)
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
  const { userId } = useAuth()
  const { id, client } = queryClientFor(userId ?? null)

  return (
    // Mounted queries keep the client they started with, so a new account needs a new tree.
    <QueryClientProvider key={id} client={client}>
      <I18nProvider>
        <ApiTokenBridge />
        {children}
      </I18nProvider>
    </QueryClientProvider>
  )
}
