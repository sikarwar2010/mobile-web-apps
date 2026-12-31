import { describe, expect, it, jest } from "@jest/globals"
import type { ConfigService } from "@nestjs/config"
import { ClerkReconcileService } from "./clerk-reconcile.service.js"
import type { ClerkUserSyncService } from "./clerk-user-sync.service.js"

describe("ClerkReconcileService", () => {
  it("skips a second tick while the previous run is still in progress", async () => {
    let release!: () => void
    const reconcileFromClerk = jest.fn(
      () =>
        new Promise<{
          totalFetched: number
          created: number
          updated: number
          deactivated: number
          errors: unknown[]
        }>(resolve => {
          release = () => resolve({ totalFetched: 1, created: 0, updated: 0, deactivated: 0, errors: [] })
        })
    )
    const service = new ClerkReconcileService(
      { get: () => undefined } as unknown as ConfigService,
      { reconcileFromClerk } as unknown as ClerkUserSyncService
    )

    const first = service.tick()
    await service.tick()
    expect(reconcileFromClerk).toHaveBeenCalledTimes(1)
    release()
    await first
    expect(reconcileFromClerk).toHaveBeenCalledTimes(1)
  })
})
