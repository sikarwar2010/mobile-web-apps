export type ClerkRetryOptions = {
  attempts?: number
  baseDelayMs?: number
  sleep?: (ms: number) => Promise<void>
}

function readStatus(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined
  if ("status" in err && typeof err.status === "number") return err.status
  if ("statusCode" in err && typeof err.statusCode === "number") return err.statusCode
  return undefined
}

export function isClerkRateLimited(err: unknown): boolean {
  if (readStatus(err) === 429) return true
  const message = err instanceof Error ? err.message : String(err)
  return /rate.?limit|too many requests/i.test(message)
}

const defaultSleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/** Retry Clerk Backend API calls on HTTP 429. Other failures fail immediately. */
export async function withClerkRateLimitRetry<T>(
  operation: () => Promise<T>,
  options: ClerkRetryOptions = {}
): Promise<T> {
  const attempts = options.attempts ?? 3
  const baseDelayMs = options.baseDelayMs ?? 250
  const sleep = options.sleep ?? defaultSleep
  let lastError: unknown

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation()
    } catch (err) {
      lastError = err
      if (!isClerkRateLimited(err) || attempt === attempts) {
        throw err
      }
      await sleep(baseDelayMs * 2 ** (attempt - 1))
    }
  }

  throw lastError
}
