import { describe, expect, it } from "@jest/globals"
import { readRedisInfo } from "./dependency-metrics.service.js"
import { metricsRegistry } from "./metrics.registry.js"
import { ProfileRequestTracker } from "./profile-request-tracker.js"
import { SignInEventsController } from "./sign-in-events.controller.js"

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

describe("SignInEventsController", () => {
  it("times only successful Google sign-ins and keeps people out of the labels", async () => {
    const controller = new SignInEventsController()
    controller.report({ platform: "android", method: "google", outcome: "success", durationMs: 9_000 })
    controller.report({ platform: "android", method: "google", outcome: "failed", durationMs: 1_000 })
    controller.report({ platform: "android", method: "google", outcome: "success" })
    const text = await metricsRegistry.metrics()
    expect(text).toContain('auth_client_google_sign_in_duration_seconds_count{platform="android"} 1')
    expect(text).toContain('auth_client_google_sign_in_duration_seconds_sum{platform="android"} 9')
    expect(text).toContain('auth_client_sign_in_events_total{platform="android",method="google",outcome="success"} 2')
  })
})
