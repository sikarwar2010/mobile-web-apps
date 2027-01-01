/** Longest a reader waits for a rate limit to clear by itself. Beyond this the screen shows the error and "Try again". */
export const MAX_AUTO_WAIT_MS = 65_000
const MAX_RETRIES = 2

/** `Retry-After` is either seconds or an HTTP date. */
export function parseRetryAfterMs(header: string | null | undefined, now = Date.now()): number | null {
  const value = header?.trim()
  if (!value) return null
  const ms = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - now
  return Number.isFinite(ms) && ms > 0 ? ms : null
}

type RequestFailure = { statusCode: number; retryAfterMs: number | null }

/**
 * Reads only. A 4xx is a decision and repeating it cannot change it, except 429 when the server says when to
 * come back. Without that a retry would only add to the load that caused the limit.
 */
export function shouldRetryQuery(failureCount: number, failure: RequestFailure | null): boolean {
  if (failure?.statusCode === 429) {
    return failureCount < 1 && failure.retryAfterMs !== null && failure.retryAfterMs <= MAX_AUTO_WAIT_MS
  }
  if (failure && failure.statusCode >= 400 && failure.statusCode < 500) return false
  return failureCount < MAX_RETRIES
}

/** Waits at least as long as the server asked. Jitter keeps many queries and phones from returning together. */
export function queryRetryDelayMs(
  failureCount: number,
  failure: RequestFailure | null,
  random: () => number = Math.random
): number {
  if (failure?.retryAfterMs) return failure.retryAfterMs + Math.round(random() * 3_000)
  const cap = Math.min(1_000 * 2 ** failureCount, 30_000)
  return Math.round(cap / 2 + (random() * cap) / 2)
}
