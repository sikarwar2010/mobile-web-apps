/**
 * Checks the Google sign-in settings that live outside this repository: in the Clerk Dashboard and in Google Cloud.
 * It starts a sign-in the way the website and the app do, and stops before anybody would type an account.
 *
 *   pnpm verify:google-signin
 *   node scripts/ops/check-google-signin.mjs --clerk https://clerk.example.com --web https://app.example.com
 *
 * Uses public endpoints only. It needs no key and prints no secret.
 */
import { pathToFileURL } from "node:url"

export const DEFAULTS = {
  clerk: "https://clerk.survey.ringerlabs.com",
  web: "https://survey.ringerlabs.com",
  mobileRedirect: "surveyapp://sso-callback",
}
const TIMEOUT_MS = 20_000

const ok = (name, detail) => ({ name, status: "ok", detail })
const fail = (name, detail, fix) => ({ name, status: "fail", detail, fix })
const unknown = (name, detail) => ({ name, status: "unknown", detail })

/** Google describes a refused request in the page or, encoded, in the address it redirects to. */
export function googleRefusal(finalUrl, page) {
  const encoded = new URL(finalUrl).searchParams.get("authError")
  const text = `${encoded ? Buffer.from(encoded, "base64").toString("utf8") : ""}\n${page}`
  return text.match(/redirect_uri_mismatch|invalid_client|deleted_client|org_internal|access_denied/)?.[0] ?? null
}

async function startGoogle(request, { clerk, redirectUrl, origin }) {
  const response = await request(`${clerk}/v1/client/sign_ins${origin ? "" : "?_is_native=1"}`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...(origin ? { origin } : { "x-mobile": "1" }),
    },
    body: new URLSearchParams({
      strategy: "oauth_google",
      redirect_url: redirectUrl,
      action_complete_redirect_url: redirectUrl,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const body = await response.json()
  const error = body.errors?.[0]
  return {
    error: error ? `${error.code}: ${error.long_message ?? error.message}` : null,
    googleUrl: body.response?.first_factor_verification?.external_verification_redirect_url ?? null,
  }
}

export async function checkGoogleSignIn(options = {}, request = fetch) {
  const { clerk, web, mobileRedirect } = { ...DEFAULTS, ...options }
  const results = []

  const settings = await (await request(`${clerk}/v1/environment`, { signal: AbortSignal.timeout(TIMEOUT_MS) })).json()
  const google = settings.user_settings?.social?.oauth_google
  results.push(
    google?.enabled && google?.authenticatable
      ? ok("Google is enabled in Clerk", "sign-in and sign-up")
      : fail("Google is enabled in Clerk", "off", "Clerk Dashboard > SSO connections > Google > enable it")
  )

  const mobile = await startGoogle(request, { clerk, redirectUrl: mobileRedirect })
  results.push(
    mobile.googleUrl
      ? ok("Clerk accepts the app's return link", mobileRedirect)
      : fail(
          "Clerk accepts the app's return link",
          mobile.error ?? "no Google address returned",
          `Clerk Dashboard > Native applications > Allowlist for mobile SSO redirect > add ${mobileRedirect}`
        )
  )

  const website = await startGoogle(request, { clerk, redirectUrl: `${web}/sign-in/sso-callback`, origin: web })
  if (!website.googleUrl) {
    results.push(fail("Clerk starts Google sign-in for the website", website.error ?? "no Google address returned"))
    return results
  }
  results.push(ok("Clerk starts Google sign-in for the website", web))

  const asked = new URL(website.googleUrl).searchParams
  const redirectUri = asked.get("redirect_uri")
  const name = "Google accepts Clerk's redirect URI"
  const answer = await request(website.googleUrl, { redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) })
  const refusal = googleRefusal(answer.url, await answer.text())
  if (refusal) {
    const fix =
      refusal === "redirect_uri_mismatch"
        ? `Google Cloud > Credentials > ${asked.get("client_id")} > Authorized redirect URIs > add ${redirectUri}`
        : `Google Cloud > check OAuth client ${asked.get("client_id")} and the consent screen`
    results.push(fail(name, refusal, fix))
  } else if (answer.ok && /\/(signin|v3\/signin)\//.test(new URL(answer.url).pathname)) {
    results.push(ok(name, redirectUri))
  } else {
    results.push(unknown(name, `Google answered ${answer.status} with a page this check does not know`))
  }
  return results
}

async function main() {
  const options = {}
  for (const key of ["clerk", "web"]) {
    const index = process.argv.indexOf(`--${key}`)
    if (index > 0) options[key] = process.argv[index + 1]
  }
  const results = await checkGoogleSignIn(options)
  for (const { name, status, detail, fix } of results) {
    console.log(`${status === "ok" ? "OK     " : status === "fail" ? "FAILED " : "UNKNOWN"} ${name} (${detail})`)
    if (fix) console.log(`        Fix: ${fix}`)
  }
  if (results.some(({ status }) => status === "fail")) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
