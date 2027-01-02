/**
 * Measures what happens after Google and Clerk have finished: the API verifies the session, loads the user and
 * answers the first screen. Runs without k6, on Windows and Linux, in about a minute.
 *
 *   PERF_DATABASE_URL=<local database ending in _perf> REDIS_URL=redis://127.0.0.1:6379 node scripts/load/auth-bootstrap.mjs
 *
 * Needs a database filled by seed-perf-db.mjs and `pnpm build`. USERS=10,50 changes the stages and STAGE_SECONDS
 * their length. Time at Google and Clerk is not included: both are replaced by local stand-ins.
 */
import { spawn } from "node:child_process"
import { mkdtempSync, openSync, readFileSync, rmSync } from "node:fs"
import { Agent, request } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { requirePerfDatabase } from "./guard.mjs"

const database = requirePerfDatabase(process.env.PERF_DATABASE_URL)
const redis = process.env.REDIS_URL
if (!redis || !["127.0.0.1", "localhost"].includes(new URL(redis).hostname)) throw new Error("Set a local REDIS_URL")
const STAGES = (process.env.USERS ?? "10,50,100,500").split(",").map(Number)
const STAGE_MS = Number(process.env.STAGE_SECONDS ?? 10) * 1000
const PORT = Number(process.env.PERF_API_PORT ?? 4100)
const BASE = `http://127.0.0.1:${PORT}`

/** P95 targets in milliseconds, from docs/google-auth-report.md. */
const ROUTES = {
  "/users/me": { label: "Sign-in bootstrap (/users/me)", target: 500 },
  "/configuration/form-catalogs": { label: "Cached master data", target: 150 },
  "/surveys?cursorPagination=true&limit=20": { label: "Survey list", target: 500 },
}
// ONLY_BOOTSTRAP=1 leaves out the first screen, to see the sign-in step on its own.
if (process.env.ONLY_BOOTSTRAP === "1") for (const route of Object.keys(ROUTES).slice(1)) delete ROUTES[route]
const SERVER = {
  auth_token_verification_duration_seconds: { label: "Token verification, server", target: 20 },
  auth_profile_load_duration_seconds: { label: "Loading user and roles, server", target: 200 },
}

const work = mkdtempSync(path.join(tmpdir(), "auth-bootstrap-"))
const tokensFile = path.join(work, "tokens.json")
const log = path.join(work, "api.log")
const secret = "perf-only-not-a-real-secret"
const output = openSync(log, "w")
const api = spawn(process.execPath, ["--import", "../../scripts/load/clerk-offline.mjs", "dist/main.js"], {
  cwd: fileURLToPath(new URL("../../apps/api", import.meta.url)),
  stdio: ["ignore", output, output],
  env: {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    SKIP_ENV_FILES: "1",
    NODE_ENV: "production",
    PORT: String(PORT),
    HOSTNAME: "127.0.0.1",
    PERF_TOKENS_FILE: tokensFile,
    DATABASE_URL: database,
    DIRECT_URL: database,
    REDIS_URL: redis,
    CLERK_SECRET_KEY: "sk_live_perf",
    CLERK_PUBLISHABLE_KEY: `pk_live_${Buffer.from("clerk.perf.invalid$").toString("base64")}`,
    CLERK_AUTHORIZED_PARTIES: "https://perf.invalid",
    CORS_ORIGIN: "http://localhost:3000",
    APP_URL: "http://localhost:3000",
    API_URL: BASE,
    NEXT_PUBLIC_API_URL: BASE,
    METRICS_BEARER_TOKEN: "perf",
    PHOTO_ACCESS_TOKEN_SECRET: secret,
    DEMAND_NOTICE_PRINT_SECRET: secret,
    STORAGE_PROVIDER: "minio",
    MINIO_ENDPOINT: "http://127.0.0.1:6392",
    MINIO_ROOT_USER: "perf",
    MINIO_ROOT_PASSWORD: secret,
    MINIO_BUCKET: "perf",
    STORAGE_BUCKET: "perf",
  },
})

const agent = new Agent({ keepAlive: true, maxSockets: Infinity })
function get(url, token) {
  const started = performance.now()
  return new Promise((resolve) => {
    const call = request(BASE + url, { agent, headers: { authorization: `Bearer ${token}` } }, (response) => {
      let body = ""
      response.setEncoding("utf8")
      response.on("data", (chunk) => (body += chunk))
      response.on("end", () => resolve({ status: response.statusCode, ms: performance.now() - started, body }))
    })
    call.setTimeout(30_000, () => call.destroy())
    call.on("error", () => resolve({ status: 0, ms: performance.now() - started, body: "" }))
    call.end()
  })
}

/** Cumulative bucket counts of each server histogram, added up over its labels. */
async function serverBuckets() {
  const { body } = await get("/metrics", "perf")
  return Object.fromEntries(
    Object.keys(SERVER).map((name) => {
      const buckets = new Map()
      for (const [, le, count] of body.matchAll(new RegExp(`^${name}_bucket\\{[^}]*le="([^"]+)"[^}]*\\} (\\d+)`, "gm")))
        buckets.set(
          Number(le.replace("+Inf", "Infinity")),
          (buckets.get(Number(le.replace("+Inf", "Infinity"))) ?? 0) + Number(count)
        )
      return [name, buckets]
    })
  )
}

const QUANTILES = [0.05, 0.5, 0.95, 0.99]
const exact = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]

/** Same estimate as Prometheus: linear between two bucket limits. */
function estimate(before, after, q) {
  const counts = [...after].map(([le, count]) => [le, count - (before.get(le) ?? 0)]).sort((a, b) => a[0] - b[0])
  const rank = q * counts.at(-1)[1]
  let low = [0, 0]
  for (const [le, count] of counts) {
    if (count >= rank)
      return (le === Infinity ? low[0] : low[0] + ((le - low[0]) * (rank - low[1])) / (count - low[1])) * 1000
    low = [le, count]
  }
}

async function stage(users, tokens) {
  const times = Object.fromEntries(Object.keys(ROUTES).map((route) => [route, []]))
  const failed = {}
  let requests = 0
  const before = await serverBuckets()
  const started = performance.now()
  const ask = async (route, token) => {
    const { status, ms } = await get(route, token)
    requests += 1
    times[route].push(ms)
    if (status !== 200) failed[status] = (failed[status] ?? 0) + 1
  }
  const [me, ...screen] = Object.keys(ROUTES)
  await Promise.all(
    Array.from({ length: users }, async (_, index) => {
      // People do not all tap in the same millisecond: the first visits spread over two seconds.
      await sleep(Math.random() * 2000)
      while (performance.now() - started < STAGE_MS) {
        await ask(me, tokens[index])
        await Promise.all(screen.map((route) => ask(route, tokens[index])))
        await sleep(1000 + Math.random() * 2000)
      }
    })
  )
  const seconds = (performance.now() - started) / 1000
  const after = await serverBuckets()
  const rows = Object.entries(ROUTES).map(([route, { label, target }]) => {
    const sorted = times[route].sort((a, b) => a - b)
    const average = sorted.reduce((sum, ms) => sum + ms, 0) / sorted.length
    return { label, target, count: sorted.length, average, values: QUANTILES.map((q) => exact(sorted, q)) }
  })
  for (const [name, { label, target }] of Object.entries(SERVER)) {
    const values = QUANTILES.map((q) => estimate(before[name], after[name], q))
    rows.push({ label, target, count: requests, average: null, values })
  }
  const errors = Object.entries(failed).map(([status, count]) => `${count} x ${status || "no answer"}`)
  console.log(
    `\n### ${users} users: ${(requests / seconds).toFixed(0)} requests/s, failed: ${errors.join(", ") || "none"}\n`
  )
  console.log(
    "| Measured, in ms | P5 | P50 | P95 | P99 | Average | P95 target | |\n| --- | --- | --- | --- | --- | --- | --- | --- |"
  )
  const show = (ms) => (ms === null ? "-" : ms < 10 ? ms.toFixed(1) : ms.toFixed(0))
  for (const { label, target, values, average } of rows)
    console.log(
      `| ${label} | ${[...values, average].map(show).join(" | ")} | ${target} | ${values[2] <= target ? "met" : "missed"} |`
    )
}

try {
  for (let attempt = 0; (await get("/live", "")).status !== 200; attempt += 1) {
    if (attempt > 60 || api.exitCode !== null)
      throw new Error(`The API did not start:\n${readFileSync(log, "utf8").slice(-3000)}`)
    await sleep(500)
  }
  const { surveyor, qc, admin } = JSON.parse(readFileSync(tokensFile, "utf8"))
  const people = [...surveyor, ...qc, ...admin]
  if (Math.max(...STAGES) > people.length) throw new Error(`At most ${people.length} users`)
  // Warm-up: fills the caches and lets Node compile the hot code. Not reported.
  for (let round = 0; round < 5; round += 1)
    await Promise.all(people.slice(-50).flatMap((token) => Object.keys(ROUTES).map((route) => get(route, token))))
  for (const users of STAGES) await stage(users, people)
} finally {
  agent.destroy()
  api.kill()
  await sleep(500)
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
