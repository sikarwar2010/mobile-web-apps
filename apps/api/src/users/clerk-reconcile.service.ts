import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import { createClerkReconcileLock, type ClerkReconcileLock } from "./clerk-reconcile-lock.js"
import { ClerkUserSyncService } from "./clerk-user-sync.service.js"

const DEFAULT_RECONCILE_INTERVAL_MS = 6 * 60 * 60 * 1000

@Injectable()
export class ClerkReconcileService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ClerkReconcileService.name)
  private timer: ReturnType<typeof setInterval> | null = null
  private running = false
  private lock: ClerkReconcileLock | null = null

  constructor(
    private readonly configService: ConfigService,
    private readonly clerkUserSync: ClerkUserSyncService
  ) {}

  onModuleInit(): void {
    const intervalMs = this.resolveIntervalMs()
    if (intervalMs <= 0) {
      this.logger.log("Clerk reconcile scheduler disabled (CLERK_RECONCILE_INTERVAL_MS=0)")
      return
    }
    this.lock = createClerkReconcileLock(this.configService.get<string>("REDIS_URL"))
    this.logger.log(`Clerk reconcile scheduler intervalMs=${intervalMs}`)
    this.timer = setInterval(() => {
      void this.tick()
    }, intervalMs)
    this.timer.unref?.()
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    void this.lock?.close()
    this.lock = null
  }

  async tick(): Promise<void> {
    if (this.running) {
      this.logger.warn("Clerk reconcile skipped — previous run still in progress")
      return
    }
    this.running = true
    let lockToken: string | null = null
    try {
      if (this.lock) {
        try {
          lockToken = await this.lock.acquire()
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          this.logger.warn(`Clerk reconcile skipped — Redis lock unavailable: ${message}`)
          return
        }
        if (!lockToken) {
          this.logger.warn("Clerk reconcile skipped — another replica holds the lock")
          return
        }
      }
      const summary = await this.clerkUserSync.reconcileFromClerk()
      this.logger.log(
        `Clerk reconcile fetched=${summary.totalFetched} created=${summary.created} updated=${summary.updated} deactivated=${summary.deactivated} errors=${summary.errors.length}`
      )
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      this.logger.warn(`Clerk reconcile failed: ${message}`)
    } finally {
      if (lockToken && this.lock) {
        try {
          await this.lock.release(lockToken)
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          this.logger.warn(`Clerk reconcile lock release failed: ${message}`)
        }
      }
      this.running = false
    }
  }

  private resolveIntervalMs(): number {
    const raw = this.configService.get<number | string>("CLERK_RECONCILE_INTERVAL_MS")
    if (raw === undefined || raw === null || raw === "") {
      return DEFAULT_RECONCILE_INTERVAL_MS
    }
    const value = typeof raw === "number" ? raw : Number(raw)
    if (!Number.isFinite(value) || value < 0) {
      return DEFAULT_RECONCILE_INTERVAL_MS
    }
    return value
  }
}
