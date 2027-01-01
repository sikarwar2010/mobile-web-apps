import type { SsoOutcome } from "./sso-outcome.ts"

/**
 * One Google sign-in can reach the app twice: as the result of the browser call and as the `sso-callback` deep link.
 * On Android the browser call may even report "dismissed" a moment before the link arrives, and if the system closed
 * the app meanwhile only the link is left. This module lets both paths share the work, so it happens exactly once.
 */
type Handled = SsoOutcome | { kind: "handled" }

let running: Promise<unknown> | null = null
const byNonce = new Map<string, Promise<Handled>>()

/** Runs `task` unless a Google sign-in is already in progress (double tap). */
export async function runSsoFlow(task: () => Promise<void>): Promise<void> {
  if (running) return
  const current = task()
  running = current
  try {
    await current
  } finally {
    running = null
  }
}

/** Resolves once the sign-in started in this process has finished, or at once when there is none. */
export async function ssoFlowSettled(): Promise<void> {
  await running?.catch(() => undefined)
}

export function readSsoNonce(url: string | null | undefined): string | null {
  return /[?&]rotating_token_nonce=([^&#]+)/.exec(url ?? "")?.[1] ?? null
}

/** The browser call already exchanged this nonce. */
export function markSsoNonceHandled(nonce: string | null): void {
  if (nonce) byNonce.set(nonce, Promise.resolve({ kind: "handled" }))
}

/** Exchanges a nonce once. Later calls for the same nonce get the first result. */
export function completeSsoNonce(nonce: string, exchange: () => Promise<SsoOutcome>): Promise<Handled> {
  const existing = byNonce.get(nonce)
  if (existing) return existing
  const started = exchange()
  byNonce.set(nonce, started)
  return started
}
