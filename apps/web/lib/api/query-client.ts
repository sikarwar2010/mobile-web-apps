import { QueryClient } from "@tanstack/react-query"
import { isAxiosError } from "axios"

/**
 * One more try for a lost connection or a failing server. A 4xx answer stays the same however often it is asked, and
 * the API client already waited for `Retry-After` before it reported a 429.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false
  const status = isAxiosError(error) ? error.response?.status : undefined
  return status === undefined || status >= 500
}

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, retry: shouldRetryQuery, refetchOnWindowFocus: false } },
  })
}

type OwnedClient = { id: number; userId: string | null; client: QueryClient }

/**
 * Query keys do not name the user, so each account gets its own cache. The client made before Clerk has loaded becomes
 * the account's; signing out or switching accounts starts an empty one.
 */
export function createQueryClientStore(): (userId: string | null) => OwnedClient {
  let current: OwnedClient | undefined
  return (userId) => {
    if (current?.userId === null && userId !== null) current.userId = userId
    if (!current || current.userId !== userId) {
      current = { id: (current?.id ?? 0) + 1, userId, client: makeQueryClient() }
    }
    return current
  }
}
