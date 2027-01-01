import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { completeSsoNonce, markSsoNonceHandled, readSsoNonce, runSsoFlow, ssoFlowSettled } from "./sso-flow.ts"
import { resolveSsoOutcome } from "./sso-outcome.ts"

describe("resolveSsoOutcome", () => {
  it("opens the session of an existing or a new Google user", () => {
    assert.deepEqual(resolveSsoOutcome({ createdSessionId: "s1" }), { kind: "session", sessionId: "s1" })
    assert.deepEqual(
      resolveSsoOutcome({
        signIn: { status: "needs_identifier", firstFactorVerification: { status: "transferable" } },
        signUp: { status: "complete", createdSessionId: "s2" },
      }),
      { kind: "session", sessionId: "s2" }
    )
  })

  it("asks for the code before any session when the phone is new", () => {
    assert.deepEqual(resolveSsoOutcome({ createdSessionId: "s1", signIn: { status: "needs_client_trust" } }), {
      kind: "verify",
      reason: "device_trust",
    })
  })

  it("keeps two-step verification", () => {
    assert.deepEqual(resolveSsoOutcome({ signIn: { status: "needs_second_factor" } }), {
      kind: "verify",
      reason: "second_factor",
    })
  })

  it("treats a refusal on Google's page as cancelled", () => {
    const signIn = { status: "needs_identifier", firstFactorVerification: { error: { code: "oauth_access_denied" } } }
    assert.deepEqual(resolveSsoOutcome({ signIn }), { kind: "cancelled" })
  })

  it("reports an account that still misses details, but ignores an older unfinished sign-up", () => {
    const signUp = { status: "missing_requirements" }
    const missing = resolveSsoOutcome({ signIn: { firstFactorVerification: { status: "transferable" } }, signUp })
    assert.ok(missing.kind === "error" && /missing required fields/.test(missing.message))
    const failed = resolveSsoOutcome({
      signIn: { firstFactorVerification: { status: "failed", error: { code: "external_account_exists" } } },
      signUp,
    })
    assert.ok(failed.kind === "error" && !/missing required/.test(failed.message) && failed.cause)
  })
})

describe("SSO flow", () => {
  it("reads the nonce from the callback link", () => {
    assert.equal(readSsoNonce("surveyapp://sso-callback?rotating_token_nonce=abc#x"), "abc")
    assert.equal(readSsoNonce("surveyapp://sso-callback"), null)
  })

  it("ignores a second tap while Google is open", async () => {
    let runs = 0
    let release = () => {}
    const open = () => {
      runs += 1
      return new Promise<void>((resolve) => {
        release = resolve
      })
    }
    const first = runSsoFlow(open)
    await runSsoFlow(open)
    let settled = false
    const waiting = ssoFlowSettled().then(() => {
      settled = true
    })
    await Promise.resolve()
    assert.equal(settled, false)
    release()
    await Promise.all([first, waiting])
    assert.equal(runs, 1)
  })

  it("can start again after a failure", async () => {
    await assert.rejects(runSsoFlow(() => Promise.reject(new Error("offline"))))
    let ran = false
    await runSsoFlow(async () => {
      ran = true
    })
    assert.ok(ran)
  })

  it("exchanges each nonce once", async () => {
    let exchanges = 0
    const exchange = async () => {
      exchanges += 1
      return { kind: "session", sessionId: "s1" } as const
    }
    await Promise.all([completeSsoNonce("n1", exchange), completeSsoNonce("n1", exchange)])
    markSsoNonceHandled("n2")
    assert.deepEqual(await completeSsoNonce("n2", exchange), { kind: "handled" })
    assert.equal(exchanges, 1)
  })
})
