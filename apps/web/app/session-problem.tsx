"use client"

import { SignOutButton } from "@clerk/nextjs"
import { Button } from "@workspace/ui/components/button"
import { useRouter } from "next/navigation"
import { useTransition } from "react"

/**
 * Shown when Clerk has a session but the API refuses it (unverified email, address linked to another account,
 * mismatched Clerk keys). Redirecting to /sign-in would loop: Clerk sends signed-in users straight back.
 */
export function SessionProblem({ message }: { message: string }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
      <div className="w-full max-w-md space-y-3">
        <h1 className="text-lg font-semibold tracking-tight">We could not open your account</h1>
        <p role="alert" className="text-sm leading-relaxed text-muted-foreground">
          {message}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <Button
            type="button"
            size="sm"
            className="rounded-xl"
            disabled={isPending}
            onClick={() => startTransition(() => router.refresh())}
          >
            {isPending ? "Checking…" : "Try again"}
          </Button>
          <SignOutButton redirectUrl="/sign-in">
            <Button type="button" variant="outline" size="sm" className="rounded-xl">
              Sign out
            </Button>
          </SignOutButton>
        </div>
      </div>
    </div>
  )
}
