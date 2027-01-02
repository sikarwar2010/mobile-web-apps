import type { DatabaseObserver } from "@workspace/database"
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from "prom-client"

/**
 * One registry per process. Prometheus adds the `service` and `instance` labels when it scrapes, so they are
 * not repeated here. Labels must stay low-cardinality: route templates and fixed words, never ids, URLs or tokens.
 */
export const metricsRegistry = new Registry()
collectDefaultMetrics({ register: metricsRegistry, prefix: "api_" })

const registers = [metricsRegistry]

/** 5 ms to 30 s. Dense below 1 s, where the latency targets (50, 150, 500, 1000 ms) sit on exact boundaries. */
export const HTTP_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.15, 0.25, 0.35, 0.5, 0.75, 1, 2.5, 5, 10, 30]
const DEPENDENCY_BUCKETS = [0.0005, 0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30]

export const httpRequestDuration = new Histogram({
  name: "http_request_duration_seconds",
  help: "Server time from the first middleware to the end of the response",
  labelNames: ["method", "route", "status_class"] as const,
  buckets: HTTP_BUCKETS,
  registers,
})

export const httpRequestsTotal = new Counter({
  name: "http_requests_total",
  help: "Finished HTTP requests by exact status code",
  labelNames: ["method", "route", "status"] as const,
  registers,
})

export const httpRequestErrorsTotal = new Counter({
  name: "http_request_errors_total",
  help: "Requests that were throttled, aborted by the client, or failed on the server",
  labelNames: ["method", "route", "kind"] as const,
  registers,
})

export const httpRequestsInFlight = new Gauge({
  name: "http_requests_in_flight",
  help: "Requests being handled right now",
  registers,
})

export const tokenVerificationDuration = new Histogram({
  name: "auth_token_verification_duration_seconds",
  help: "Clerk session token verification, including any signing-key download",
  labelNames: ["outcome"] as const,
  buckets: DEPENDENCY_BUCKETS,
  registers,
})

export const profileLoadDuration = new Histogram({
  name: "auth_profile_load_duration_seconds",
  help: "Resolving a verified identity to the database user, roles and permissions",
  labelNames: ["outcome"] as const,
  buckets: DEPENDENCY_BUCKETS,
  registers,
})

export const clerkProfileSyncDuration = new Histogram({
  name: "auth_clerk_profile_sync_duration_seconds",
  help: "Calls to the Clerk Backend API for a user profile",
  labelNames: ["outcome"] as const,
  buckets: DEPENDENCY_BUCKETS,
  registers,
})

export const authRejectionsTotal = new Counter({
  name: "auth_rejections_total",
  help: "Requests refused by the authentication guard",
  labelNames: ["reason"] as const,
  registers,
})

export const profileRequestsTotal = new Counter({
  name: "auth_profile_requests_total",
  help: "GET /users/me requests; repeated=true when the same user asked less than five seconds earlier",
  labelNames: ["repeated"] as const,
  registers,
})

export const clientSignInEventsTotal = new Counter({
  name: "auth_client_sign_in_events_total",
  help: "Sign-in outcomes reported by the apps",
  labelNames: ["platform", "method", "outcome"] as const,
  registers,
})

export const clientSessionReadyDuration = new Histogram({
  name: "auth_client_session_ready_duration_seconds",
  help: "App-reported time from a signed-in session to a loaded profile, including the network",
  labelNames: ["platform"] as const,
  buckets: [0.1, 0.25, 0.5, 1, 2, 3, 5, 8, 13, 20, 30],
  registers,
})

export const clientGoogleSignInDuration = new Histogram({
  name: "auth_client_google_sign_in_duration_seconds",
  help: "App-reported time from tapping Continue with Google to a session, including the time the person spends at Google",
  labelNames: ["platform"] as const,
  buckets: [1, 2, 3, 5, 8, 13, 20, 30, 45, 60, 90, 120],
  registers,
})

const databaseQueryDuration = new Histogram({
  name: "db_query_duration_seconds",
  help: "Time for one SQL statement, excluding the wait for a pooled connection",
  labelNames: ["operation", "outcome"] as const,
  buckets: DEPENDENCY_BUCKETS,
  registers,
})

const databaseTransactionDuration = new Histogram({
  name: "db_transaction_duration_seconds",
  help: "Time from BEGIN to COMMIT or ROLLBACK",
  labelNames: ["outcome"] as const,
  buckets: DEPENDENCY_BUCKETS,
  registers,
})

export const databaseObserver: DatabaseObserver = {
  onQuery: ({ operation, seconds, failed }) =>
    databaseQueryDuration.observe({ operation, outcome: failed ? "error" : "ok" }, seconds),
  onTransaction: ({ outcome, seconds }) => databaseTransactionDuration.observe({ outcome }, seconds),
}

type PoolCounts = { totalCount: number; idleCount: number; waitingCount: number; options: { max: number } }

export function registerDatabasePool(pool: PoolCounts): void {
  const name = "db_pool_connections"
  metricsRegistry.removeSingleMetric(name)
  new Gauge({
    name,
    help: "Connections held by this process, and callers waiting for one",
    labelNames: ["state"] as const,
    registers,
    collect() {
      this.set({ state: "active" }, pool.totalCount - pool.idleCount)
      this.set({ state: "idle" }, pool.idleCount)
      this.set({ state: "waiting" }, pool.waitingCount)
      this.set({ state: "max" }, pool.options.max)
    },
  })
}

export const storageOperationDuration = new Histogram({
  name: "storage_operation_duration_seconds",
  help: "Object storage calls",
  labelNames: ["operation", "outcome"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
  registers,
})

export const cacheRequestsTotal = new Counter({
  name: "cache_requests_total",
  help: "Reads from the shared reference-data cache",
  labelNames: ["cache", "result"] as const,
  registers,
})

/** Runs `work` and records how long it took and whether it failed. */
export async function timed<T>(
  histogram: Histogram<"operation" | "outcome">,
  operation: string,
  work: () => Promise<T>
): Promise<T> {
  const stop = histogram.startTimer({ operation })
  try {
    const result = await work()
    stop({ outcome: "ok" })
    return result
  } catch (error) {
    stop({ outcome: "error" })
    throw error
  }
}
