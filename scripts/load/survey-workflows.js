/**
 * k6 workflows for the survey API, run only against a local or staging API with synthetic data.
 *
 *   k6 run -e API_URL=http://127.0.0.1:4100 -e TOKENS=tokens.json -e VUS=50 scripts/load/survey-workflows.js
 *
 * Mix per 10 users: 7 surveyors, 2 administrators, 1 QC reviewer. Each iteration is one visit to the app, with the
 * pauses a person makes. TOKENS comes from clerk-offline.mjs. Results are end-to-end times seen by the client;
 * server-only times are in http_request_duration_seconds on the API.
 */
import { check, group, sleep } from "k6"
import { SharedArray } from "k6/data"
import exec from "k6/execution"
import http from "k6/http"
import { Counter, Rate, Trend } from "k6/metrics"

const API_URL = __ENV.API_URL || "http://127.0.0.1:4100"
const VUS = Number(__ENV.VUS || 10)
const WARMUP = __ENV.WARMUP || "10s"
const STEADY = __ENV.STEADY || "45s"
const ARRIVAL_SECONDS = Number(__ENV.ARRIVAL_SECONDS || 15)
const THINK = Number(__ENV.THINK || 1)
const PRODUCTION_HOSTS = ["survey.ringerlabs.com", "api.survey.ringerlabs.com"]
if (PRODUCTION_HOSTS.some((host) => API_URL.includes(host))) {
  throw new Error("Refusing to load-test production")
}

const tokens = new SharedArray("tokens", () => [JSON.parse(open(__ENV.TOKENS))])[0]

const ordinary = new Trend("ordinary_duration", true)
/** Uploads carry a file, so they are reported apart from ordinary requests. */
const uploadTime = new Trend("upload_duration", true)
const PHOTO_BYTES = Number(__ENV.PHOTO_KB || 200) * 1024
const photo = new Uint8Array(PHOTO_BYTES)
photo.set([0xff, 0xd8, 0xff, 0xe0])
const throttled = new Counter("throttled")
const serverErrors = new Rate("server_errors")
const wrongStatus = new Counter("unexpected_status")
const ROUTES = [
  "me",
  "unread",
  "states",
  "districts",
  "ulbs",
  "wards",
  "catalogs",
  "pins",
  "summary",
  "organization",
  "analytics",
  "registry",
  "web_surveys",
  "users",
  "survey_detail",
  "audit_history",
  "qc_metrics",
  "qc_wards",
  "qc_registry",
  "qc_survey",
  "field_metrics",
  "mobile_surveys",
  "record",
  "draft_create",
  "draft_save",
  "floor_create",
  "owner_create",
  "submit",
]
const routeTimes = Object.fromEntries(ROUTES.map((name) => [name, new Trend(`route_${name}`, true)]))

export const options = {
  discardResponseBodies: false,
  scenarios: {
    warmup: {
      executor: "constant-vus",
      vus: VUS,
      duration: WARMUP,
      exec: "visit",
      tags: { phase: "warmup" },
      gracefulStop: "5s",
    },
    steady: {
      executor: "constant-vus",
      vus: VUS,
      duration: STEADY,
      startTime: WARMUP,
      exec: "visit",
      tags: { phase: "steady" },
      gracefulStop: "10s",
    },
  },
  summaryTrendStats: ["count", "avg", "min", "p(5)", "p(50)", "p(90)", "p(95)", "p(99)", "max"],
  thresholds:
    __ENV.ENFORCE === "1"
      ? {
          ordinary_duration: ["p(5)<=50", "p(50)<=150", "p(95)<=500", "p(99)<=1000"],
          server_errors: ["rate<0.001"],
          throttled: ["count==0"],
          unexpected_status: ["count==0"],
        }
      : {},
}

/** Warm-up requests are sent but not counted. */
function measure(name, response, expected = [200, 201]) {
  if (exec.scenario.name === "steady") {
    if (name === "upload") uploadTime.add(response.timings.duration)
    else {
      ordinary.add(response.timings.duration)
      routeTimes[name].add(response.timings.duration)
    }
    if (response.status === 429) throttled.add(1)
    serverErrors.add(response.status >= 500 || response.status === 0)
    if (!expected.includes(response.status)) {
      wrongStatus.add(1, { route: name, status: String(response.status) })
      if (__ENV.DEBUG) console.warn(`${name} ${response.status} ${String(response.body).slice(0, 300)}`)
    }
  }
  return response
}

function client(token) {
  const params = { headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } }
  const entry = (method, path, body) => [method, API_URL + path, body ? JSON.stringify(body) : null, params]
  return {
    /** Sends the requests one screen makes together, in parallel, as the real clients do. */
    screen(requests) {
      const names = Object.keys(requests)
      const responses = http.batch(names.map((name) => entry("GET", requests[name])))
      return Object.fromEntries(names.map((name, index) => [name, measure(name, responses[index])]))
    },
    upload: (surveyId) =>
      measure(
        "upload",
        http.post(
          `${API_URL}/photos/upload`,
          { surveyId, photoType: "FRONT", file: http.file(photo.buffer, "front.jpg", "image/jpeg") },
          { headers: { Authorization: `Bearer ${token}` } }
        )
      ),
    send: (name, method, path, body) => measure(name, http.request(...entry(method, path, body))),
  }
}

const think = (seconds) => sleep(seconds * THINK * (0.5 + Math.random()))
const data = (response) => (response.status < 300 ? response.json("data") : null)

/** What each virtual user keeps between visits, like the cache of an app that stays open. */
const memory = { ready: false, arrived: false }

function surveyor(vu) {
  const n = 1 + ((vu - 1) % tokens.surveyor.length)
  const api = client(tokens.surveyor[n - 1])
  const city = 1 + (n % 6)
  const geo = {
    stateId: "st-1",
    districtId: `di-${1 + Math.floor((city - 1) / 2)}`,
    ulbId: `ul-${city}`,
    wardId: `wa-${city}-${1 + (Math.floor(n / 6) % 25)}`,
  }
  if (!memory.ready) {
    group("surveyor: start", () => {
      api.send("me", "GET", "/users/me")
      api.screen({
        catalogs: "/configuration/form-catalogs",
        wards: `/wards?ulbId=${geo.ulbId}&limit=100`,
        pins: `/ulbs/${geo.ulbId}/pin-codes`,
      })
      memory.ready = true
    })
  }
  const dayStart = encodeURIComponent(new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString())
  const home = api.screen({
    field_metrics: `/surveys/field-metrics?scope=self&todayStart=${dayStart}`,
    mobile_surveys: "/surveys?cursorPagination=true&limit=20",
    unread: "/notifications/unread-count",
  })
  const items = data(home.mobile_surveys)
  think(2)
  const first = items && (items.items || items)[0]
  if (first) api.send("record", "GET", `/surveys/${first.id}/record`)
  think(2)

  const key = `${Date.now()}${vu}${exec.vu.iterationInScenario}`
  const created = data(
    api.send("draft_create", "POST", "/surveys", { ...geo, propertyId: `TEMP-${key}`, assessmentYear: "AY_2026_2027" })
  )
  if (!created) return
  const save = (patch) =>
    api.send("draft_save", "PATCH", `/surveys/${created.id}`, { ...patch, operationId: `op-${key}`, source: "MOBILE" })
  think(2)
  save({
    parcelNumber: key.slice(-5),
    unitSubNo: String(1 + (vu % 900)),
    constructedYear: 2001,
    propertyUse: "RESIDENTIAL",
    propertyType: "RESIDENTIAL_SELF",
  })
  think(2)
  save({
    respondentName: "Perf Owner",
    relationshipWithOwner: "SELF",
    mobileNumber: "9876543210",
    ownershipType: "INDIVIDUAL",
  })
  think(2)
  save({
    houseDoorNo: "12",
    locality: "Perf",
    colony: "Perf",
    city: "Perf",
    pinCode: "244001",
    situation: "INTERIOR",
    roadType: "RCC",
    taxRateZone: "BELOW_9M",
    waterConnection: "YES",
    sourceOfWater: "GOVERNMENT_TAP",
    sanitationType: "SEWER_SYSTEM",
    solidWasteCollection: true,
    latitude: 28.51,
    longitude: 78.52,
    gpsAccuracyMeters: 5,
  })
  think(1)
  api.send("floor_create", "POST", "/floors", {
    surveyId: created.id,
    floorPosition: "GROUND_FLOOR",
    usageFactor: "RESIDENTIAL",
    constructionType: "PAKKA_BUILDING_WITH_RCC_ROOF",
    areaSqFt: 500,
  })
  api.send("owner_create", "POST", "/coowners", {
    surveyId: created.id,
    name: "Perf Owner",
    fatherOrHusbandName: "Perf Parent",
    mobile: "9876543210",
  })
  api.upload(created.id)
  think(1)
  api.send("submit", "POST", `/surveys/${created.id}/submit`)
  think(2)
}

function administrator(vu) {
  const api = client(tokens.admin[(Math.floor(vu / 10) * 2 + (vu % 2)) % tokens.admin.length])
  if (!memory.ready) {
    api.send("me", "GET", "/users/me")
    api.screen({
      states: "/states?page=1&limit=100",
      districts: "/districts?stateId=st-1&limit=100",
      ulbs: "/ulbs?districtId=di-1&limit=100",
    })
    memory.ready = true
  }
  api.screen({
    summary: "/dashboard/summary",
    organization: "/dashboard/organization",
    analytics: "/dashboard/analytics",
    unread: "/notifications/unread-count",
  })
  think(4)
  api.screen({ registry: "/survey-registry?page=1&limit=20", wards: "/wards?ulbId=ul-1&limit=100" })
  think(3)
  api.send("registry", "GET", `/survey-registry?page=1&limit=20&search=${encodeURIComponent("Sample 4" + (vu % 1000))}`)
  think(3)
  const list = api.screen({ web_surveys: "/surveys?page=1&limit=20", users: "/users?page=1&limit=20" })
  const row = (data(list.web_surveys) || {}).items
  const survey = row ? row[0] : (data(list.web_surveys) || [])[0]
  think(3)
  if (survey)
    api.screen({
      survey_detail: `/surveys/${survey.id}`,
      audit_history: `/surveys/${survey.id}/audit-history?page=1&limit=20`,
    })
  think(4)
}

function reviewer(vu) {
  const n = 1 + (Math.floor(vu / 10) % tokens.qc.length)
  const api = client(tokens.qc[n - 1])
  const ulbId = `ul-${1 + (n % 6)}`
  if (!memory.ready) {
    api.send("me", "GET", "/users/me")
    memory.ready = true
  }
  api.screen({
    qc_metrics: `/qc/metrics?ulbId=${ulbId}`,
    qc_wards: `/qc/wards?ulbId=${ulbId}`,
    unread: "/notifications/unread-count",
  })
  think(3)
  const registry = data(api.send("qc_registry", "GET", `/qc/registry?ulbId=${ulbId}&page=1&limit=20`))
  const items = registry && (registry.items || registry.rows || registry)
  think(3)
  if (items && items[0]) api.send("qc_survey", "GET", `/qc/survey/${items[0].id}`)
  think(5)
}

export function visit() {
  const vu = exec.vu.idInTest
  // Users arrive over ARRIVAL_SECONDS. With 0, everyone opens the app in the same instant.
  if (!memory.arrived) {
    memory.arrived = true
    sleep(Math.random() * ARRIVAL_SECONDS)
  }
  const kind = vu % 10
  if (kind < 7) surveyor(vu)
  else if (kind < 9) administrator(vu)
  else reviewer(vu)
  check(null, { "visit finished": () => true })
}

export function handleSummary(summary) {
  const row = (name) => {
    const v = summary.metrics[name] && summary.metrics[name].values
    if (!v || !v.count) return null
    const ms = (key) => Math.round(v[key] * 10) / 10
    return {
      n: v.count,
      p5: ms("p(5)"),
      p50: ms("p(50)"),
      p90: ms("p(90)"),
      p95: ms("p(95)"),
      p99: ms("p(99)"),
      avg: ms("avg"),
      max: ms("max"),
    }
  }
  const overall = row("ordinary_duration")
  const steadySeconds = Number(STEADY.replace("s", ""))
  const value = (name, key) => (summary.metrics[name] ? summary.metrics[name].values[key] : 0)
  const result = {
    vus: VUS,
    steady: STEADY,
    overall,
    uploads: row("upload_duration"),
    requestsPerSecond: overall ? Math.round((overall.n / steadySeconds) * 10) / 10 : 0,
    serverErrorRate: value("server_errors", "rate"),
    throttled: value("throttled", "count"),
    unexpectedStatus: value("unexpected_status", "count"),
    routes: Object.fromEntries(ROUTES.map((name) => [name, row(`route_${name}`)]).filter(([, v]) => v)),
  }
  const line = (name, v) =>
    `${name.padEnd(16)}${[v.n, v.p5, v.p50, v.p90, v.p95, v.p99, v.avg, v.max].map((x) => String(x).padStart(9)).join("")}`
  const text = [
    `VUs ${VUS}, ${result.requestsPerSecond} req/s, 5xx ${(result.serverErrorRate * 100).toFixed(3)}%, 429 ${result.throttled}, unexpected ${result.unexpectedStatus}`,
    `${"ms".padEnd(16)}${["n", "p5", "p50", "p90", "p95", "p99", "avg", "max"].map((x) => x.padStart(9)).join("")}`,
    line("ALL", overall || {}),
    ...(result.uploads ? [line("(uploads)", result.uploads)] : []),
    ...Object.entries(result.routes)
      .sort((a, b) => b[1].p95 - a[1].p95)
      .map(([name, v]) => line(name, v)),
  ].join("\n")
  return { stdout: `${text}\n`, ...(__ENV.OUT ? { [__ENV.OUT]: JSON.stringify(result, null, 2) } : {}) }
}
