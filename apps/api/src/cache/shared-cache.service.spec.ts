import { beforeEach, describe, expect, it, jest } from "@jest/globals"
import type { ConfigService } from "@nestjs/config"
import { SharedCacheService, type CacheStore } from "./shared-cache.service.js"

class MemoryStore implements CacheStore {
  readonly values = new Map<string, string>()
  down = false

  get = (key: string) => this.answer(() => this.values.get(key) ?? null)
  set = (key: string, value: string) => this.answer(() => this.values.set(key, value))
  del = (key: string) => this.answer(() => this.values.delete(key))

  private answer<T>(work: () => T): Promise<T> {
    return this.down ? Promise.reject(new Error("redis is down")) : Promise.resolve(work())
  }
}

class TestCache extends SharedCacheService {
  constructor(private readonly memory: CacheStore | null) {
    super({ get: () => undefined } as unknown as ConfigService)
  }

  protected override store() {
    return this.memory
  }
}

describe("SharedCacheService", () => {
  let store: MemoryStore
  let cache: TestCache

  beforeEach(() => {
    store = new MemoryStore()
    cache = new TestCache(store)
  })

  it("loads once and then answers from the cache", async () => {
    const load = jest.fn(() => Promise.resolve({ a: 1 }))
    expect(await cache.getOrLoad("formCatalogs", "all", load)).toEqual({ a: 1 })
    expect(await cache.getOrLoad("formCatalogs", "all", load)).toEqual({ a: 1 })
    expect(load).toHaveBeenCalledTimes(1)
  })

  it("shares one load between simultaneous readers", async () => {
    const load = jest.fn(() => new Promise<number>(resolve => setTimeout(() => resolve(7), 10)))
    const values = await Promise.all(Array.from({ length: 50 }, () => cache.getOrLoad("dashboard", "scope-a", load)))
    expect(new Set(values)).toEqual(new Set([7]))
    expect(load).toHaveBeenCalledTimes(1)
  })

  it("keeps different scopes apart", async () => {
    await cache.getOrLoad("dashboard", "scope-a", () => Promise.resolve("a"))
    expect(await cache.getOrLoad("dashboard", "scope-b", () => Promise.resolve("b"))).toBe("b")
  })

  it("reads the database when Redis is down or missing", async () => {
    store.down = true
    expect(await cache.getOrLoad("formCatalogs", "all", () => Promise.resolve(1))).toBe(1)
    await expect(cache.invalidate("formCatalogs", "all")).resolves.toBeUndefined()
    expect(await new TestCache(null).getOrLoad("formCatalogs", "all", () => Promise.resolve(2))).toBe(2)
  })

  it("passes a failed load on and does not keep it", async () => {
    await expect(cache.getOrLoad("dashboard", "x", () => Promise.reject(new Error("db")))).rejects.toThrow("db")
    expect(await cache.getOrLoad("dashboard", "x", () => Promise.resolve("ok"))).toBe("ok")
  })

  it("does not store a value that was read before an invalidation", async () => {
    let finish: (value: string) => void = () => undefined
    const old = cache.getOrLoad("formCatalogs", "all", () => new Promise<string>(resolve => (finish = resolve)))
    await new Promise(resolve => setTimeout(resolve, 5))
    await cache.invalidate("formCatalogs", "all")
    finish("old")
    expect(await old).toBe("old")
    expect(await cache.getOrLoad("formCatalogs", "all", () => Promise.resolve("new"))).toBe("new")
  })
})
