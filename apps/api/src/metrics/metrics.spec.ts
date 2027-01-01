import { describe, expect, it } from "@jest/globals"
import { readRedisInfo } from "./dependency-metrics.service.js"
import { ProfileRequestTracker } from "./profile-request-tracker.js"

describe("ProfileRequestTracker", () => {
  it("flags only quick repeats by the same user", () => {
    const tracker = new ProfileRequestTracker()
    expect(tracker.record("a", 0)).toBe(false)
    expect(tracker.record("b", 100)).toBe(false)
    expect(tracker.record("a", 4_999)).toBe(true)
    expect(tracker.record("a", 9_999)).toBe(false)
  })
})

describe("readRedisInfo", () => {
  it("reads one exact field", () => {
    const info = "# Memory\r\nused_memory:1024\r\nused_memory_rss:9999\r\nmaxmemory:2048\r\n"
    expect(readRedisInfo(info, "used_memory")).toBe(1024)
    expect(readRedisInfo(info, "maxmemory")).toBe(2048)
    expect(readRedisInfo(info, "keyspace_hits")).toBe(0)
  })
})
