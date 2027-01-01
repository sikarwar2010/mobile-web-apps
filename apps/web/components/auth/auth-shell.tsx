"use client"

import { LanguageSwitcher, useI18n } from "@/lib/i18n/i18n-provider"
import Image from "next/image"
import type { ReactNode } from "react"

/** Frame of the sign-in and sign-up pages. Clerk draws the form, including Google when it is on in the Dashboard. */
export function AuthShell({ note, children }: { note: string; children: ReactNode }) {
  const { t } = useI18n()
  return (
    <main className="flex min-h-svh flex-col items-center gap-6 bg-background px-4 py-6 sm:justify-center">
      <div className="flex w-full max-w-100 justify-end">
        <LanguageSwitcher />
      </div>
      <div className="flex flex-col items-center gap-3 text-center">
        <Image
          src="/logo.png"
          alt="Ringerlabs"
          width={220}
          height={40}
          priority
          className="h-10 w-auto object-contain dark:hidden"
        />
        <Image
          src="/logo-dark.png"
          alt="Ringerlabs"
          width={220}
          height={40}
          priority
          className="hidden h-10 w-auto object-contain dark:block"
        />
        <p className="max-w-100 text-sm text-muted-foreground">{t(note)}</p>
      </div>
      <div className="flex min-h-96 w-full max-w-100 justify-center">{children}</div>
      <p className="text-xs text-muted-foreground">Powered by RingerLabs Technologies</p>
    </main>
  )
}
