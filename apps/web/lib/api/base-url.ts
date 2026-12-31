/** Resolve the Nest API origin for browser and server fetches. */
export function resolvePublicApiBaseUrl(
  apiUrl: string | undefined = process.env.NEXT_PUBLIC_API_URL,
  nodeEnv: string | undefined = process.env.NODE_ENV
): string {
  const trimmed = apiUrl?.trim() ?? ""
  if (trimmed) {
    return trimmed.replace(/\/$/, "")
  }
  if (nodeEnv === "production") {
    throw new Error("NEXT_PUBLIC_API_URL is not configured")
  }
  return "http://localhost:4000"
}
