/** The API counts per minute, so a longer wait means something else is wrong and the person should see the error. */
const MAX_WAIT_MS = 65_000

/**
 * How long to wait before the single retry after a 429, or `null` to report the error now. Never sooner than the
 * server asked. The random part keeps several requests, and several open tabs, from returning at the same moment.
 */
export function rateLimitDelayMs(retryAfter: unknown, random: () => number = Math.random): number | null {
  const seconds = Number(retryAfter)
  const wait = Number.isFinite(seconds) && seconds > 0 ? seconds * 1_000 : 1_000
  if (wait > MAX_WAIT_MS) return null
  return wait + Math.round(random() * Math.min(wait * 0.25, 3_000))
}
