import { InjectQueue } from "@nestjs/bullmq"
import { Injectable, Logger } from "@nestjs/common"
import { JOB_QUEUE_NAMES } from "@workspace/jobs"
import type { Queue } from "bullmq"
import { Gauge } from "prom-client"
import { PrismaService } from "../prisma/prisma.service.js"
import { StorageService } from "../storage/storage.service.js"
import { metricsRegistry } from "./metrics.registry.js"

const registers = [metricsRegistry]
const PROBE_TIMEOUT_MS = 2_000

const dependencyUp = new Gauge({
  name: "dependency_up",
  help: "1 when the dependency answered the last probe",
  labelNames: ["dependency"] as const,
  registers,
})
const dependencyResponse = new Gauge({
  name: "dependency_response_seconds",
  help: "Time the dependency took to answer the last probe",
  labelNames: ["dependency"] as const,
  registers,
})
const databaseSessions = new Gauge({
  name: "db_server_sessions",
  help: "PostgreSQL sessions on this database by state, and sessions waiting for a lock",
  labelNames: ["state"] as const,
  registers,
})
const redisMemory = new Gauge({ name: "redis_memory_used_bytes", help: "Memory used by Redis data", registers })
const redisMemoryLimit = new Gauge({
  name: "redis_memory_max_bytes",
  help: "Redis maxmemory; 0 is no limit",
  registers,
})
const redisKeyspace = new Gauge({
  name: "redis_keyspace_lookups",
  help: "Key lookups since Redis started",
  labelNames: ["result"] as const,
  registers,
})
const queueJobs = new Gauge({
  name: "queue_jobs",
  help: "BullMQ jobs by queue and state",
  labelNames: ["queue", "state"] as const,
  registers,
})

const QUEUE_STATES = ["waiting", "active", "delayed", "failed"] as const

function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${PROBE_TIMEOUT_MS} ms`)), PROBE_TIMEOUT_MS)
  })
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer))
}

export function readRedisInfo(info: string, field: string): number {
  const value = Number(new RegExp(`^${field}:(\\d+)`, "m").exec(info)?.[1])
  return Number.isFinite(value) ? value : 0
}

/** Gauges for the database, Redis, queues and object storage. Probes run only when Prometheus scrapes. */
@Injectable()
export class DependencyMetricsService {
  private readonly logger = new Logger(DependencyMetricsService.name)
  private readonly queues: Queue[]
  private running: Promise<void> | null = null

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    @InjectQueue(JOB_QUEUE_NAMES.imports) imports: Queue,
    @InjectQueue(JOB_QUEUE_NAMES.exports) exports: Queue,
    @InjectQueue(JOB_QUEUE_NAMES.storageCleanup) storageCleanup: Queue,
    @InjectQueue(JOB_QUEUE_NAMES.imageMigration) imageMigration: Queue
  ) {
    this.queues = [imports, exports, storageCleanup, imageMigration]
  }

  /** Overlapping scrapes share one round of probes. */
  refresh(): Promise<void> {
    this.running ??= this.probeAll().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async probeAll(): Promise<void> {
    await Promise.all([
      this.probe("postgres", () => this.readDatabase()),
      this.probe("redis", () => this.readRedis()),
      this.probe("storage", async () => {
        const health = await this.storage.healthCheck()
        if (!health.healthy) throw new Error("storage reported unhealthy")
      }),
    ])
  }

  private async probe(dependency: string, work: () => Promise<void>): Promise<void> {
    const startedAt = performance.now()
    try {
      await withTimeout(work())
      dependencyUp.set({ dependency }, 1)
      dependencyResponse.set({ dependency }, (performance.now() - startedAt) / 1000)
    } catch (error) {
      dependencyUp.set({ dependency }, 0)
      this.logger.warn(`metrics probe failed dependency=${dependency}: ${String(error)}`)
    }
  }

  private async readDatabase(): Promise<void> {
    const rows = await this.prisma.db.$queryRaw<Array<{ state: string; sessions: bigint }>>`
      SELECT CASE WHEN wait_event_type = 'Lock' THEN 'waiting_for_lock' ELSE replace(state, ' ', '_') END AS state,
             count(*) AS sessions
      FROM pg_stat_activity
      WHERE datname = current_database() AND state IS NOT NULL
      GROUP BY 1`
    databaseSessions.reset()
    databaseSessions.set({ state: "waiting_for_lock" }, 0)
    for (const row of rows) databaseSessions.set({ state: row.state }, Number(row.sessions))
  }

  private async readRedis(): Promise<void> {
    const client = await this.queues[0]!.client
    const info = await client.info()
    redisMemory.set(readRedisInfo(info, "used_memory"))
    redisMemoryLimit.set(readRedisInfo(info, "maxmemory"))
    redisKeyspace.set({ result: "hit" }, readRedisInfo(info, "keyspace_hits"))
    redisKeyspace.set({ result: "miss" }, readRedisInfo(info, "keyspace_misses"))
    await Promise.all(
      this.queues.map(async queue => {
        const counts = await queue.getJobCounts(...QUEUE_STATES)
        for (const state of QUEUE_STATES) queueJobs.set({ queue: queue.name, state }, counts[state] ?? 0)
      })
    )
  }
}
