import { describe, expect, it } from "@jest/globals"
import { CLERK_PROFILE_SYNC_TTL_MS, shouldSyncClerkProfile } from "./clerk-auth.guard.js"

describe("shouldSyncClerkProfile", () => {
  const now = Date.parse("2026-10-06T00:00:00.000Z")

  it("skips Clerk while the local profile is inside the sync window", () => {
    expect(
      shouldSyncClerkProfile({
        isActive: true,
        email: "surveyor@example.com",
        lastLoginAt: new Date(now - 1_000),
        nowMs: now,
        ttlMs: CLERK_PROFILE_SYNC_TTL_MS,
      })
    ).toBe(false)
  })

  it("refreshes Clerk after the sync window and for a placeholder email", () => {
    expect(
      shouldSyncClerkProfile({
        isActive: true,
        email: "surveyor@example.com",
        lastLoginAt: new Date(now - CLERK_PROFILE_SYNC_TTL_MS),
        nowMs: now,
        ttlMs: CLERK_PROFILE_SYNC_TTL_MS,
      })
    ).toBe(true)
    expect(
      shouldSyncClerkProfile({
        isActive: true,
        email: "user_a@clerk.local",
        lastLoginAt: new Date(now),
        nowMs: now,
        ttlMs: CLERK_PROFILE_SYNC_TTL_MS,
      })
    ).toBe(true)
  })
})
