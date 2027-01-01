/** Runs the real `sso-callback` screen against a fake Clerk client. */
import "./app-hooks.mjs"
import assert from "node:assert/strict"
import { afterEach, describe, it } from "node:test"

const { createElement: h, StrictMode } = await import("react")
const { clerk, navigation, sso } = await import("./fakes.mjs")
const { render, settle, until } = await import("./render.mjs")
const { default: SsoCallbackScreen } = await import("@/app/sso-callback")
const { markSsoNonceHandled, runSsoFlow } = await import("@/features/auth/lib/sso-flow")

let app
async function open(nonce) {
  navigation.params = nonce ? { rotating_token_nonce: nonce } : {}
  app = await render(h(StrictMode, null, h(SsoCallbackScreen)))
}
afterEach(async () => {
  await app.unmount()
  clerk.signOut()
  sso.reset()
  navigation.reset()
})

describe("Google callback link", () => {
  it("finishes the sign-in after Android closed the app during Google login", async () => {
    sso.onReload = (signIn) => {
      signIn.status = "complete"
      signIn.createdSessionId = "sess_1"
    }
    await open("cold")
    await until(() => navigation.redirect)
    await settle(50)
    assert.deepEqual(sso.reloads, ["cold"])
    assert.equal(navigation.redirect, "/")
    assert.equal(navigation.backs, 0)
  })

  it("creates the account of a first-time Google user", async () => {
    sso.onReload = (signIn) => {
      signIn.firstFactorVerification = { status: "transferable" }
    }
    await open("new-user")
    await until(() => navigation.redirect)
    await settle(50)
    assert.equal(sso.transfers, 1)
    assert.equal(navigation.redirect, "/")
  })

  it("goes back to the sign-in screen at once when the browser call already handled the link", async () => {
    await open("seen")
    assert.equal(sso.reloads.length, 1)
    await app.unmount()
    sso.reset()
    markSsoNonceHandled("handled")
    await open("handled")
    await settle(500)
    assert.deepEqual(sso.reloads, [])
    assert.equal(navigation.backs, 1)
  })

  it("waits for a sign-in that is still running in the app", async () => {
    let finish
    const running = runSsoFlow(() => new Promise((resolve) => (finish = resolve)))
    await open("running")
    await settle(50)
    assert.deepEqual(sso.reloads, [])
    markSsoNonceHandled("running")
    finish()
    await running
    await settle(500)
    assert.deepEqual(sso.reloads, [])
    assert.equal(navigation.backs, 1)
  })

  it("shows an error instead of loading for ever", async () => {
    sso.onReload = () => {
      throw new Error("Network request failed")
    }
    await open("offline")
    await settle(50)
    assert.equal(navigation.status.variant, "error")
    assert.match(navigation.status.description, /internet connection/)
  })

  it("refuses a link this app never asked for", async () => {
    sso.signIn.id = undefined
    await open("foreign")
    await settle(50)
    assert.deepEqual(sso.reloads, [])
    assert.match(navigation.status.description, /no longer valid/)
  })
})
