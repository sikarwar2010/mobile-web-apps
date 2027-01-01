import assert from "node:assert/strict"
import { test } from "node:test"
import { googleFailureOutcome, googleOutcome, sendSignInReport } from "./sign-in-report.ts"

test("a switched-off Google connection is told apart from other failures", () => {
  const disabled = {
    clerkError: true,
    errors: [
      {
        code: "form_param_value_invalid",
        message: "oauth_google does not match one of the allowed values for parameter strategy",
        meta: { paramName: "strategy" },
      },
    ],
  }
  assert.equal(googleFailureOutcome(disabled), "not_enabled")
  assert.equal(googleFailureOutcome(new Error("Network request failed")), "failed")
})

test("a pending code is not counted as success or failure", () => {
  assert.equal(googleOutcome({ kind: "session", sessionId: "s" }), "success")
  assert.equal(googleOutcome({ kind: "verify", reason: "device_trust" }), null)
  assert.equal(googleOutcome({ kind: "cancelled" }), "cancelled")
  assert.equal(googleOutcome({ kind: "error", message: "x" }), "failed")
})

test("only fixed words and a bounded duration leave the phone", async () => {
  const sent: { url: string; body: unknown; headers: unknown }[] = []
  const send = (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)), headers: init.headers })
    return Promise.resolve()
  }
  await sendSignInReport(
    "https://api.example",
    { platform: "android", method: "session", outcome: "success", durationMs: 812.4 },
    send
  )
  await sendSignInReport(
    "https://api.example",
    { platform: "ios", method: "session", outcome: "success", durationMs: 9e9 },
    send
  )
  assert.deepEqual(sent, [
    {
      url: "https://api.example/auth/sign-in-events",
      body: { platform: "android", method: "session", outcome: "success", durationMs: 812 },
      headers: { "Content-Type": "application/json" },
    },
    {
      url: "https://api.example/auth/sign-in-events",
      body: { platform: "ios", method: "session", outcome: "success" },
      headers: { "Content-Type": "application/json" },
    },
  ])
})

test("a report that cannot be delivered is dropped quietly", async () => {
  await sendSignInReport("https://api.example", { platform: "android", method: "google", outcome: "failed" }, () =>
    Promise.reject(new Error("offline"))
  )
  await sendSignInReport("", { platform: "android", method: "google", outcome: "failed" }, () => {
    throw new Error("must not be called")
  })
})
