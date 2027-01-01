"use client"

import { useI18n } from "@/lib/i18n/i18n-provider"
import { ClerkProvider } from "@clerk/nextjs"
import { useEffect, useState, type ComponentProps, type ReactNode } from "react"

type Localization = ComponentProps<typeof ClerkProvider>["localization"]

/** Clerk's forms follow the language chosen in the app. The Hindi texts are only downloaded when needed. */
export function LocalizedClerkProvider({ children }: { children: ReactNode }) {
  const { language } = useI18n()
  const [hindi, setHindi] = useState<Localization>()

  useEffect(() => {
    if (language !== "hi" || hindi) return
    let cancelled = false
    import("@clerk/localizations/hi-IN").then(
      ({ hiIN }) => {
        // Texts only. The package is typed against a newer @clerk/shared than @clerk/nextjs pins.
        if (!cancelled) setHindi(hiIN as Localization)
      },
      () => undefined
    )
    return () => {
      cancelled = true
    }
  }, [language, hindi])

  return (
    <ClerkProvider
      localization={language === "hi" ? hindi : undefined}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/dashboard"
      signUpFallbackRedirectUrl="/dashboard"
      afterSignOutUrl="/sign-in"
    >
      {children}
    </ClerkProvider>
  )
}
