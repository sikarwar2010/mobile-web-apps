/**
 * Decides when GET /users/me may run. One Clerk session has at most one request in flight, whatever asks for it.
 *
 * - `session`: a session appeared or changed. Runs once per session.
 * - `user`: the person asked for it, or Clerk reported a changed name, phone or role request.
 * - `poll`: the waiting-for-approval timer.
 * - `resume`: app foreground, reconnect and background sync. Skipped while the last answer is recent.
 */
export type ProfileRefreshReason = "session" | "user" | "poll" | "resume"

/** A role change reaches an open app within this time. The API authorizes every request itself in the meantime. */
export const PROFILE_FRESH_MS = 60_000

export type ProfileRefreshResult = {
  /** The server answered, so `resume` triggers can rest. */
  confirmed: boolean
  /** From a 429: automatic triggers stay quiet this long. */
  retryAfterMs?: number | null
}

type Run = (signal: AbortSignal) => Promise<ProfileRefreshResult>

export function profileSessionKey(clerkUserId: string | null, sessionId: string | null | undefined): string | null {
  return clerkUserId ? `${clerkUserId}:${sessionId ?? ""}` : null
}

export function createProfileRefresher(now: () => number = Date.now) {
  let active: { key: string; controller: AbortController; promise: Promise<void> } | null = null
  let confirmed: { key: string; at: number } | null = null
  let quietUntil = 0

  const cancel = () => {
    active?.controller.abort()
    active = null
  }

  return {
    request(key: string, reason: ProfileRefreshReason, run: Run): Promise<void> {
      if (active?.key === key) return active.promise
      // Another session's answer can no longer be used.
      cancel()
      const automatic = reason === "resume" || reason === "poll"
      if (automatic && now() < quietUntil) return Promise.resolve()
      if (reason === "resume" && confirmed?.key === key && now() - confirmed.at < PROFILE_FRESH_MS) {
        return Promise.resolve()
      }
      const controller = new AbortController()
      const entry = { key, controller, promise: Promise.resolve() }
      active = entry
      entry.promise = run(controller.signal)
        .then((result) => {
          if (active !== entry) return
          if (result.confirmed) confirmed = { key, at: now() }
          quietUntil = result.retryAfterMs ? now() + result.retryAfterMs : 0
        })
        .finally(() => {
          if (active === entry) active = null
        })
      return entry.promise
    },
    /** Sign-out: nothing from the old session may run or count as recent. */
    reset(): void {
      cancel()
      confirmed = null
      quietUntil = 0
    },
  }
}
