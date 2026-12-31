import { Redis } from "ioredis"
import { randomUUID } from "node:crypto"
import { redisConnectionOptions } from "../jobs/redis-connection.js"

export const CLERK_RECONCILE_LOCK_KEY = "clerk:reconcile:lock"
export const CLERK_RECONCILE_LOCK_TTL_MS = 10 * 60 * 1000

export type ClerkReconcileLock = {
  acquire(): Promise<string | null>
  release(token: string): Promise<void>
  close(): Promise<void>
}

export function createClerkReconcileLock(redisUrl: string | undefined): ClerkReconcileLock | null {
  const url = redisUrl?.trim()
  if (!url) return null

  const redis = new Redis({
    ...redisConnectionOptions(url),
    maxRetriesPerRequest: 1,
    lazyConnect: true,
  })
  redis.on("error", () => {
    // Acquire/release callers log and skip the run. Avoid unhandled reconnect noise.
  })

  return {
    async acquire() {
      if (redis.status === "wait") {
        await redis.connect()
      }
      const token = randomUUID()
      const result = await redis.set(CLERK_RECONCILE_LOCK_KEY, token, "PX", CLERK_RECONCILE_LOCK_TTL_MS, "NX")
      return result === "OK" ? token : null
    },
    async release(token: string) {
      const current = await redis.get(CLERK_RECONCILE_LOCK_KEY)
      if (current === token) {
        await redis.del(CLERK_RECONCILE_LOCK_KEY)
      }
    },
    close() {
      redis.disconnect()
      return Promise.resolve()
    },
  }
}
