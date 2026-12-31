import { clerkMiddleware } from "@clerk/nextjs/server"
import { NextResponse } from "next/server"
import { isMalformedServerActionHeader, readServerActionId } from "@/lib/server-action-id"

const withClerk = clerkMiddleware({
  signInUrl: "/sign-in",
  signUpUrl: "/sign-up",
})

/**
 * Next.js 16 uses `proxy.ts` (formerly middleware).
 * Auth checks live on resources (e.g. `(dashboard)/layout.tsx` via `auth.protect()`).
 * Keep `clerkMiddleware()` so Clerk session context is available to those calls.
 *
 * Malformed `Next-Action` values such as scanner probes (`x`) are rejected here
 * with HTTP 400. The framework warning is not suppressed. Valid 42-character
 * action IDs continue through to Next.js.
 */
export default function proxy(...args: Parameters<typeof withClerk>) {
  const request = args[0]
  const actionHeader = request.headers.get("next-action")
  if (isMalformedServerActionHeader(actionHeader)) {
    const actionId = readServerActionId(actionHeader)
    console.warn(
      `Rejected malformed Next-Action header path=${request.nextUrl.pathname} length=${actionId?.length ?? 0}`
    )
    return new NextResponse("Invalid Server Action request.", {
      status: 400,
      headers: { "cache-control": "private, no-store" },
    })
  }
  return withClerk(...args)
}

export const config = {
  matcher: [
    // Skip Next.js internals and static files (unless in search params)
    "/((?!_next|healthz|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
}
