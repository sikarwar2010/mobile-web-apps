/**
 * Load tests must never reach Clerk. Preload this into the API process (`node --import`): it answers Clerk's
 * signing-key and user endpoints from memory, so tokens are still really signed and really verified.
 * It also writes one session token per synthetic user to PERF_TOKENS_FILE.
 */
import { createPublicKey, createSign, generateKeyPairSync } from "node:crypto"
import { writeFileSync } from "node:fs"
import { requirePerfDatabase } from "./guard.mjs"

requirePerfDatabase(process.env.DATABASE_URL)

const KID = "ins_perf"
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
const jwk = { ...createPublicKey(privateKey).export({ format: "jwk" }), kid: KID, alg: "RS256", use: "sig" }

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url")
function sessionToken(sub) {
  const now = Math.floor(Date.now() / 1000)
  const claims = {
    sub,
    sid: `sess_${sub}`,
    iss: "https://clerk.perf.invalid",
    iat: now - 10,
    nbf: now - 10,
    exp: now + 86_400,
  }
  const body = `${encode({ alg: "RS256", kid: KID, typ: "JWT" })}.${encode(claims)}`
  return `${body}.${createSign("RSA-SHA256").update(body).sign(privateKey, "base64url")}`
}

const counts = { admin: 100, qc: 50, surveyor: 500 }
const tokens = Object.fromEntries(
  Object.entries(counts).map(([kind, count]) => [
    kind,
    Array.from({ length: count }, (_, index) => sessionToken(`user_${kind}_${index + 1}`)),
  ])
)
if (process.env.PERF_TOKENS_FILE) writeFileSync(process.env.PERF_TOKENS_FILE, JSON.stringify(tokens))

const realFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.hostname !== "api.clerk.com") return realFetch(input, init)
  if (url.pathname === "/v1/jwks") return Response.json({ keys: [jwk] })
  return Response.json(
    { errors: [{ code: "perf_offline", message: "Clerk is offline in load tests" }] },
    { status: 503 }
  )
}
