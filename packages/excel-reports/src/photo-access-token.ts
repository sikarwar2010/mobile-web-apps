import { createHmac, timingSafeEqual } from "node:crypto"

export type PhotoAccessClaims = {
  photoId: string
  exp: number
  jobId?: string
}

function b64url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input
  return buf.toString("base64url")
}

function fromB64url(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8")
}

export function signPhotoAccessToken(claims: PhotoAccessClaims, secret: string): string {
  const payload = b64url(JSON.stringify(claims))
  const sig = createHmac("sha256", secret).update(payload).digest("base64url")
  return `${payload}.${sig}`
}

export function verifyPhotoAccessToken(token: string, secret: string): PhotoAccessClaims {
  const [payload, sig] = token.split(".")
  if (!payload || !sig) {
    throw new Error("Invalid photo access token")
  }
  const expected = createHmac("sha256", secret).update(payload).digest("base64url")
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error("Invalid photo access token signature")
  }
  const claims = JSON.parse(fromB64url(payload)) as PhotoAccessClaims
  if (!claims.photoId || !claims.exp || Date.now() > claims.exp) {
    throw new Error("Photo access token expired")
  }
  return claims
}

/** Excel Parcel Images URL: `{apiBase}/photos/access/{photoId}?token=...`. Never includes an object key. */
export function buildPhotoAccessUrl(apiBaseUrl: string, photoId: string, token: string): string {
  const base = apiBaseUrl.trim().replace(/\/+$/, "")
  const id = photoId.trim()
  if (!base || !id || !token.trim()) return ""
  return `${base}/photos/access/${encodeURIComponent(id)}?token=${encodeURIComponent(token)}`
}

export function resolvePhotoAccessSecret(env: {
  PHOTO_ACCESS_TOKEN_SECRET?: string
  DEMAND_NOTICE_PRINT_SECRET?: string
  CLERK_SECRET_KEY?: string
}): string {
  return (
    env.PHOTO_ACCESS_TOKEN_SECRET?.trim() ||
    env.DEMAND_NOTICE_PRINT_SECRET?.trim() ||
    env.CLERK_SECRET_KEY?.trim() ||
    ""
  )
}
