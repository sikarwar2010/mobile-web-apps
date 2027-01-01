import assert from "node:assert/strict"
import { beforeEach, describe, it } from "node:test"

let scripts
let load
let onRejected
let copy = 0

beforeEach(async () => {
  scripts = []
  globalThis.window = {}
  globalThis.document = {
    createElement: () => {
      const script = { removed: false, remove: () => void (script.removed = true) }
      return script
    },
    head: { append: (script) => scripts.push(script) },
  }
  // A fresh copy of the module stands for a fresh page.
  const loader = await import(`./google-maps-loader.ts?page=${(copy += 1)}`)
  load = loader.loadGoogleMaps
  onRejected = loader.onGoogleMapsRejected
})

const arrive = () => {
  globalThis.window.google = { maps: { Map: class {}, Marker: class {} } }
  globalThis.window.__surveyMapsReady()
}

describe("loadGoogleMaps", () => {
  it("adds one script however many maps ask for it", async () => {
    const both = Promise.all([load("key"), load("key")])
    arrive()
    const [first, second] = await both
    assert.equal(first, second)
    await load("key")
    assert.equal(scripts.length, 1)
    const url = new URL(scripts[0].src)
    assert.equal(url.origin + url.pathname, "https://maps.googleapis.com/maps/api/js")
    assert.equal(url.searchParams.get("key"), "key")
  })

  it("tries again after a lost connection", async () => {
    const failed = load("key")
    scripts[0].onerror()
    await assert.rejects(failed, { reason: "network" })
    assert.equal(scripts[0].removed, true)
    const next = load("key")
    arrive()
    await next
    assert.equal(scripts.length, 2)
  })

  it("tells open maps about a refused key and stops asking Google", async () => {
    const loaded = load("key")
    arrive()
    await loaded
    let told = 0
    const stop = onRejected(() => (told += 1))
    onRejected(() => (told += 1))
    stop()
    globalThis.window.gm_authFailure()
    assert.equal(told, 1)
    await assert.rejects(load("key"), { reason: "rejected" })
    assert.equal(scripts.length, 1)
  })
})
