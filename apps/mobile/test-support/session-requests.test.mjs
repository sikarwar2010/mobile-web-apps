/**
 * Counts the requests the real session, sync and catalog code makes. The route handler limit is the API's own:
 * 120 per user per minute, and all catalog categories share one handler.
 */
import "./app-hooks.mjs"
import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, it } from "node:test"

const { createElement: h, StrictMode, useEffect } = await import("react")
const { camera, clerk, device, files, imageCache, screens, server, storage } = await import("./fakes.mjs")
const { render, settle } = await import("./render.mjs")
const { AppSessionProvider, useAppSession } = await import("@/features/auth/session/AppSessionProvider")
const { QueryProvider } = await import("@/services/query/QueryProvider")
const { NetworkProvider } = await import("@/lib/network/NetworkProvider")
const { useOfflineCatalogs } = await import("@/features/surveys/hooks/use-catalog")
const { default: AppLayout } = await import("@/app/(app)/_layout")

const ME = /GET \/users\/me$/
const CATALOG = /GET \/configuration\//
const seen = { mounts: 0, session: null }

const profile = (id, change = {}) => ({
  id: `db_${id}`,
  clerkUserId: id,
  email: `${id}@example.test`,
  fullName: id,
  isActive: true,
  permissions: ["survey:view"],
  tenantRoles: [{ id: "a1", roleName: "SURVEYOR", isActive: true, ulbId: "ulb" }],
  ...change,
})
const subject = (request) => JSON.parse(Buffer.from(request.headers.get("Authorization").split(".")[1], "base64")).sub

let me
function respond(request) {
  if (ME.test(`${request.method} ${request.path}`)) return me(subject(request))
  if (request.path === "/configuration/form-catalogs") return { data: {} }
  if (request.path.startsWith("/configuration/")) {
    return server.count(CATALOG) > 120 ? { status: 429, message: "ThrottlerException" } : { data: { items: [] } }
  }
  return { data: {} }
}

function SurveyScreen() {
  useOfflineCatalogs()
  useEffect(() => {
    seen.mounts += 1
  }, [])
  return null
}
function SessionProbe() {
  seen.session = useAppSession()
  return null
}
const app = (strict = false) => {
  const tree = h(
    NetworkProvider,
    null,
    h(QueryProvider, null, h(AppSessionProvider, null, h(SessionProbe), h(AppLayout)))
  )
  return strict ? h(StrictMode, null, tree) : tree
}

let view
beforeEach(() => {
  server.reset()
  server.handler = respond
  server.latencyMs = 5
  storage.clear()
  screens.Current = SurveyScreen
  seen.mounts = 0
  me = (id) => ({ data: profile(id) })
  device.setOnline(true)
  device.setAppState("active")
})
afterEach(async () => {
  await view?.unmount()
  clerk.signOut()
})

describe("profile requests", () => {
  it("loads the profile once per session, however often Clerk replaces its user object", async (t) => {
    clerk.signIn("user_a")
    view = await render(app())
    await settle(1_300)
    for (let i = 0; i < 20; i += 1) await settle(60, () => clerk.touchUser())
    await settle(1_300)
    t.diagnostic(`20 Clerk updates: /users/me=${server.count(ME)} catalogs=${server.count(CATALOG)} screen mounts=${seen.mounts}`)
    assert.equal(server.count(ME), 1)
    assert.equal(seen.mounts, 1, "the open screen was unmounted")
    assert.ok(server.count(CATALOG) <= 9, `catalog requests: ${server.count(CATALOG)}`)
  })

  it("sends one request in Strict Mode", async () => {
    clerk.signIn("user_a")
    view = await render(app(true))
    await settle(1_300)
    assert.equal(server.count(ME), 1)
    assert.equal(server.count(CATALOG), 1)
  })

  it("joins every trigger that arrives while a request is running", async () => {
    server.latencyMs = 150
    clerk.signIn("user_a")
    view = await render(app())
    await settle(20)
    await settle(300, () => {
      device.setAppState("background")
      device.setAppState("active")
      clerk.touchUser()
      void seen.session.refresh()
      void seen.session.refresh("resume")
    })
    assert.equal(server.count(ME), 1)
    assert.equal(seen.session.state.status, "ready")
  })

  it("rests on foreground, camera returns and reconnects while the last answer is recent", async () => {
    clerk.signIn("user_a")
    view = await render(app())
    await settle(1_300)
    for (let i = 0; i < 10; i += 1) {
      await settle(20, () => {
        device.setAppState("background")
        device.setAppState("active")
      })
    }
    await settle(30, () => device.setOnline(false))
    await settle(1_300, () => device.setOnline(true))
    assert.equal(server.count(ME), 1)
    assert.equal(server.count(CATALOG), 2, "the reconnect refetches what is on screen once")
    assert.equal(seen.mounts, 1)
  })

  it("keeps the open screen while the person refreshes", async () => {
    clerk.signIn("user_a")
    view = await render(app())
    await settle(100)
    await settle(100, () => void seen.session.refresh())
    assert.equal(server.count(ME), 2)
    assert.equal(seen.mounts, 1)
  })

  it("never shows one account's late answer to the next account", async () => {
    server.latencyMs = 120
    clerk.signIn("user_a")
    view = await render(app())
    await settle(40)
    await settle(300, () => clerk.signIn("user_b"))
    assert.equal(server.requests.find((r) => ME.test(`${r.method} ${r.path}`)).aborted, true)
    assert.equal(seen.session.state.profile.clerkUserId, "user_b")
    assert.equal(server.count(ME), 2)
    assert.equal([...storage.keys()].some((key) => key.includes("user_a")), false)
    assert.ok(imageCache.cleared > 0, "viewed photos stayed on the phone")
  })

  it("loads again after signing out and back in", async () => {
    clerk.signIn("user_a")
    view = await render(app())
    await settle(100)
    await settle(50, () => seen.session.signOut())
    assert.equal(seen.session.state.status, "signed_out")
    await settle(100, () => clerk.signIn("user_a", "sess_2"))
    assert.equal(seen.session.state.status, "ready")
    assert.equal(server.count(ME), 2)
  })

  it("copies a changed Clerk name to the account once", async () => {
    clerk.signIn("user_a")
    view = await render(app())
    await settle(100)
    await settle(150, () => clerk.touchUser({ fullName: "New Name" }))
    for (let i = 0; i < 5; i += 1) await settle(20, () => clerk.touchUser())
    assert.equal(server.count(/POST \/users\/sync$/), 1)
    assert.equal(server.count(ME), 2)
  })

  it("keeps the screen and stays quiet after a 429", async () => {
    clerk.signIn("user_a")
    view = await render(app())
    await settle(100)
    me = () => ({ status: 429, message: "ThrottlerException", headers: { "Retry-After": "42" } })
    await settle(100, () => void seen.session.refresh())
    for (let i = 0; i < 5; i += 1) await settle(20, () => void seen.session.refresh("resume"))
    assert.equal(server.count(ME), 2)
    assert.equal(seen.session.state.status, "ready")
    assert.equal(seen.mounts, 1)
  })

  it("closes the app shell when the account is disabled", async () => {
    clerk.signIn("user_a")
    view = await render(app())
    await settle(100)
    me = () => ({ status: 401, message: "Your account has been disabled. Please contact the system administrator." })
    await settle(100, () => void seen.session.refresh())
    assert.equal(seen.session.state.status, "disabled")
  })

  it("asks an API without the bundled endpoint for each catalog", async () => {
    server.handler = (request) =>
      request.path === "/configuration/form-catalogs" ? { status: 404, message: "Cannot GET" } : respond(request)
    clerk.signIn("user_a")
    view = await render(app())
    await settle(600)
    assert.deepEqual([server.count(/form-catalogs$/), server.count(CATALOG)], [1, 10], JSON.stringify(server.requests.map((r) => r.path)))
  })
})

describe("photo taken while Android closed the app", () => {
  const note = JSON.stringify({ surveyId: "local-1", photoType: "FRONT", startedAt: "2027-01-01T05:00:00.000Z" })
  const queued = () => JSON.parse(storage.get("survey-outbox:v1:db_user_a:local-1") ?? "null")?.photos ?? []

  it("is queued for its survey when the app opens again", async () => {
    storage.set("photo-capture:v1:db_user_a", note)
    files.set("camera/1.jpg", "pixels")
    camera.pending = { canceled: false, assets: [{ uri: "camera/1.jpg", width: 4000, height: 3000 }] }
    clerk.signIn("user_a")
    view = await render(app())
    await settle(200)
    assert.equal(queued().length, 1)
    assert.equal(queued()[0].capturedAt, "2027-01-01T05:00:00.000Z")
    assert.equal(files.get(queued()[0].uri), "pixels")
    assert.equal(storage.has("photo-capture:v1:db_user_a"), false)
  })

  it("is never given to another account", async () => {
    storage.set("photo-capture:v1:db_user_a", note)
    camera.pending = { canceled: false, assets: [{ uri: "camera/1.jpg", width: 100, height: 100 }] }
    clerk.signIn("user_b")
    view = await render(app())
    await settle(200)
    assert.equal([...storage.keys()].some((key) => key.startsWith("survey-outbox")), false)
    camera.pending = null
  })
})
