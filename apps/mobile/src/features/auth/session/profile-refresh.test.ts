import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { PROFILE_FRESH_MS, createProfileRefresher, type ProfileRefreshResult } from "./profile-refresh.ts"

function setup(result: ProfileRefreshResult = { confirmed: true }) {
  let time = 1_000_000
  let runs = 0
  const refresher = createProfileRefresher(() => time)
  const run = async () => {
    runs += 1
    return result
  }
  return { refresher, run, runs: () => runs, advance: (ms: number) => (time += ms) }
}

describe("createProfileRefresher", () => {
  it("lets resume run again only when the last answer is old", async () => {
    const { refresher, run, runs, advance } = setup()
    await refresher.request("a", "session", run)
    await refresher.request("a", "resume", run)
    assert.equal(runs(), 1)
    advance(PROFILE_FRESH_MS)
    await refresher.request("a", "resume", run)
    assert.equal(runs(), 2)
  })

  it("does not count a failed load as recent", async () => {
    const { refresher, run, runs } = setup({ confirmed: false })
    await refresher.request("a", "session", run)
    await refresher.request("a", "resume", run)
    assert.equal(runs(), 2)
  })

  it("holds automatic triggers for the time a 429 asked for, but not the person", async () => {
    const { refresher, run, runs, advance } = setup({ confirmed: false, retryAfterMs: 30_000 })
    await refresher.request("a", "poll", run)
    await refresher.request("a", "poll", run)
    await refresher.request("a", "resume", run)
    assert.equal(runs(), 1)
    await refresher.request("a", "user", run)
    assert.equal(runs(), 2)
    advance(30_000)
    await refresher.request("a", "poll", run)
    assert.equal(runs(), 3)
  })

  it("aborts the old session's request when another session asks", async () => {
    const { refresher, run } = setup()
    let aborted = false
    void refresher.request("a", "session", (signal) => {
      signal.addEventListener("abort", () => (aborted = true))
      return new Promise(() => undefined)
    })
    await refresher.request("b", "session", run)
    assert.equal(aborted, true)
  })
})
