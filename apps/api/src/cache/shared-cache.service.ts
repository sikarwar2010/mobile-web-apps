import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import { Redis } from "ioredis"
import { redisConnectionOptions } from "../jobs/redis-connection.js"
import { cacheRequestsTotal } from "../metrics/metrics.registry.js"

/** Names are metric labels and key prefixes. The version changes when the stored shape changes. */
const CACHES = {
  formCatalogs: { prefix: "cache:form-catalogs:v1", ttlSeconds: 300 },
  dashboard: { prefix: "cache:dashboard:v1", ttlSeconds: 20 },
} as const

export type CacheName = keyof typeof CACHES

/** What the cache needs from Redis. */
export type CacheStore = {
  get: (key: string) => Promise<string | null>
  set: (key: string, value: string, mode: "EX", seconds: number) => Promise<unknown>
  del: (key: string) => Promise<unknown>
}

/**
 * A small read-through cache in Redis.
 *
 * - Redis is optional here: when it is slow or down, callers read the database as if there were no cache.
 * - Callers that ask for the same key at the same time share one load, so an expired key cannot start a stampede.
 * - A key must name everything the value depends on. Tenant data is keyed by the caller's whole scope.
 */
@Injectable()
export class SharedCacheService implements OnModuleDestroy {
  private readonly logger = new Logger(SharedCacheService.name)
  private readonly loading = new Map<string, Promise<unknown>>()
  private client: Redis | null = null
  private lastWarningAt = 0

  constructor(private readonly configService: ConfigService) {}

  async getOrLoad<T>(cache: CacheName, key: string, load: () => Promise<T>): Promise<T> {
    const fullKey = `${CACHES[cache].prefix}:${key}`
    const active = this.loading.get(fullKey)
    if (active) {
      cacheRequestsTotal.inc({ cache, result: "shared" })
      return active as Promise<T>
    }
    const work = this.readOrLoad(cache, fullKey, load)
    this.loading.set(fullKey, work)
    try {
      return await work
    } finally {
      if (this.loading.get(fullKey) === work) this.loading.delete(fullKey)
    }
  }

  /** Call after the write is committed. A load that started before it is not stored afterwards. */
  async invalidate(cache: CacheName, key: string): Promise<void> {
    const fullKey = `${CACHES[cache].prefix}:${key}`
    this.loading.delete(fullKey)
    try {
      await this.store()?.del(fullKey)
    } catch (error) {
      this.warn("invalidate", error)
    }
  }

  private async readOrLoad<T>(cache: CacheName, fullKey: string, load: () => Promise<T>): Promise<T> {
    const store = this.store()
    let reachable = store !== null
    if (store) {
      try {
        const saved = await store.get(fullKey)
        if (saved !== null) {
          const value = JSON.parse(saved) as T
          cacheRequestsTotal.inc({ cache, result: "hit" })
          return value
        }
      } catch (error) {
        reachable = false
        this.warn("read", error)
      }
    }
    cacheRequestsTotal.inc({ cache, result: reachable ? "miss" : "unavailable" })
    const current = this.loading.get(fullKey)
    const value = await load()
    if (store && reachable && this.loading.get(fullKey) === current) {
      const { ttlSeconds } = CACHES[cache]
      // Spread expiry so keys written together do not all expire together.
      const seconds = ttlSeconds + Math.round(Math.random() * ttlSeconds * 0.1)
      await store
        .set(fullKey, JSON.stringify(value), "EX", seconds)
        .catch((error: unknown) => this.warn("write", error))
    }
    return value
  }

  protected store(): CacheStore | null {
    if (!this.client) {
      const url = this.configService.get<string>("REDIS_URL")
      if (!url) return null
      this.client = new Redis({
        ...redisConnectionOptions(url),
        // A cache must never be slower than the query it replaces.
        commandTimeout: 250,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: times => Math.min(times * 500, 10_000),
      })
      this.client.on("error", (error: unknown) => this.warn("connection", error))
    }
    return this.client.status === "ready" ? this.client : null
  }

  private warn(step: string, error: unknown): void {
    const now = Date.now()
    if (now - this.lastWarningAt < 60_000) return
    this.lastWarningAt = now
    this.logger.warn(
      `Shared cache ${step} failed; reading from the database: ${error instanceof Error ? error.message : String(error)}`
    )
  }

  async onModuleDestroy() {
    const client = this.client
    this.client = null
    if (client) await client.quit().catch(() => client.disconnect())
  }
}
