import assert from "node:assert/strict"
import { test } from "node:test"
import { checkGoogleSignIn, googleRefusal } from "./check-google-signin.mjs"

const GOOGLE =
  "https://accounts.google.com/o/oauth2/auth?client_id=client-1&redirect_uri=https%3A%2F%2Fclerk.example%2Fv1%2Foauth_callback"

function stub({ enabled = true, allowlisted = true, googlePage = "", googlePath = "/v3/signin/identifier" } = {}) {
  return async (url, init) => {
    if (url.endsWith("/v1/environment"))
      return Response.json({ user_settings: { social: { oauth_google: { enabled, authenticatable: enabled } } } })
    if (url.includes("/v1/client/sign_ins")) {
      if (init.body.get("redirect_url").startsWith("surveyapp:") && !allowlisted)
        return Response.json({ errors: [{ code: "resource_missmatch", message: "mismatch" }] }, { status: 400 })
      return Response.json({
        response: { first_factor_verification: { external_verification_redirect_url: GOOGLE } },
      })
    }
    return { ok: true, status: 200, url: `https://accounts.google.com${googlePath}`, text: async () => googlePage }
  }
}
const run = async (answers) =>
  (await checkGoogleSignIn({ clerk: "https://clerk.example", web: "https://web.example" }, stub(answers))).map(
    ({ status }) => status
  )

test("passes when Clerk and Google accept every request", async () => {
  assert.deepEqual(await run(), ["ok", "ok", "ok", "ok"])
})

test("names the setting to change", async () => {
  const results = await checkGoogleSignIn(
    { clerk: "https://clerk.example", web: "https://web.example" },
    stub({ allowlisted: false, googlePage: "Error 400: redirect_uri_mismatch" })
  )
  assert.deepEqual(
    results.map(({ status }) => status),
    ["ok", "fail", "ok", "fail"]
  )
  assert.match(results[1].fix, /surveyapp:\/\/sso-callback/)
  assert.match(results[3].fix, /client-1.*https:\/\/clerk\.example\/v1\/oauth_callback/)
})

test("reports a switched-off connection, and does not call an unknown page a success", async () => {
  assert.equal((await run({ enabled: false }))[0], "fail")
  assert.equal((await run({ googlePath: "/something-new" }))[3], "unknown")
})

test("reads the refusal that Google puts in the address", () => {
  const authError = Buffer.from("\n\x15redirect_uri_mismatch\x12").toString("base64")
  const url = `https://accounts.google.com/signin/oauth/error?authError=${encodeURIComponent(authError)}`
  assert.equal(googleRefusal(url, ""), "redirect_uri_mismatch")
  assert.equal(googleRefusal("https://accounts.google.com/v3/signin/identifier", "Sign in"), null)
})
