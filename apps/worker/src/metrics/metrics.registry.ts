import type { CreatePrismaClientOptions } from "@workspace/database"
import { collectDefaultMetrics, Gauge, Histogram, Registry } from "prom-client"

/**
 * Worker metrics. Database metrics share their names with the API; Prometheus adds the `service` label per target.
 * Labels are queue and job names from `@workspace/jobs`, never job ids, file names or people.
 */
export const metricsRegistry = new Registry()
collectDefaultMetrics({ register: metricsRegistry, prefix: "worker_" })

const registers = [metricsRegistry]

export const jobDuration = new Histogram({
  name: "job_duration_seconds",
  help: "Time one attempt of a background job ran",
  labelNames: ["queue", "job", "outcome"] as const,
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300, 900],
  registers,
})

export const jobWait = new Histogram({
  name: "job_queue_wait_seconds",
  help: "Time a background job waited in its queue before its first attempt",
  labelNames: ["queue", "job"] as const,
  buckets: [0.01, 0.05, 0.1, 0.5, 1, 5, 15, 30, 60, 300, 900, 3600],
  registers,
})

const queryDuration = new Histogram({
  name: "db_query_duration_seconds",
  help: "Database statement duration seen by this service",
  labelNames: ["operation", "outcome"] as const,
  buckets: [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
  registers,
})

const transactionDuration = new Histogram({
  name: "db_transaction_duration_seconds",
  help: "Time from BEGIN to COMMIT or ROLLBACK",
  labelNames: ["outcome"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
  registers,
})

export const databaseObserver: NonNullable<CreatePrismaClientOptions["observer"]> = {
  onQuery: ({ operation, seconds, failed }) => {
    queryDuration.observe({ operation, outcome: failed ? "error" : "ok" }, seconds)
  },
  onTransaction: ({ outcome, seconds }) => {
    transactionDuration.observe({ outcome }, seconds)
  },
}

type DatabasePool = Parameters<NonNullable<CreatePrismaClientOptions["onPool"]>>[0]
let pool: DatabasePool | undefined

export function registerDatabasePool(next: DatabasePool): void {
  pool = next
}

new Gauge({
  name: "db_pool_connections",
  help: "Connections in the worker pool by state",
  labelNames: ["state"] as const,
  registers,
  collect() {
    if (!pool) return
    this.set({ state: "active" }, pool.totalCount - pool.idleCount)
    this.set({ state: "idle" }, pool.idleCount)
    this.set({ state: "waiting" }, pool.waitingCount)
    this.set({ state: "max" }, pool.options.max ?? 10)
  },
})
