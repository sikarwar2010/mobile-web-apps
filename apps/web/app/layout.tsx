import { ThemeProvider } from "@/components/theme-provider"
import { AppProviders } from "@/providers/app-providers"
import { ClerkProvider } from "@clerk/nextjs"
import { Toaster } from "@workspace/ui/components/sonner"
import "@workspace/ui/globals.css"
import { cn } from "@workspace/ui/lib/utils"
import { geistMono, geistSans } from "@/lib/fonts"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Ringerlabs Survey GIS Application",
  description:
    "Municipal property survey and GIS operations portal. Powered by Ringerlabs Technologies. www.ringerlabs.com",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  if (process.env.NODE_ENV === "production") {
    const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() ?? ""
    if (!publishableKey.startsWith("pk_live_")) {
      throw new Error("Production web requires a pk_live_ Clerk publishable key")
    }
  }

  return (
    <ClerkProvider
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/dashboard"
      signUpFallbackRedirectUrl="/dashboard"
      afterSignOutUrl="/sign-in"
    >
      <html
        lang="en"
        suppressHydrationWarning
        className={cn("antialiased", geistMono.variable, "font-sans", geistSans.variable)}
      >
        <body>
          <ThemeProvider>
            <AppProviders>
              {children}
              <Toaster richColors closeButton position="top-right" />
            </AppProviders>
          </ThemeProvider>
        </body>
      </html>
    </ClerkProvider>
  )
}
