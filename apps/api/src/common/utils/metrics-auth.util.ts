import { timingSafeEqual } from "node:crypto"
import { UnauthorizedException } from "@nestjs/common"

/** Fail closed: scrapes need `Authorization: Bearer <METRICS_BEARER_TOKEN>`. */
export function assertMetricsBearer(authorization: string | undefined, expectedToken: string | undefined): void {
  const expected = expectedToken?.trim() ?? ""
  if (!expected) {
    throw new UnauthorizedException("Metrics endpoint is not configured")
  }
  const header = authorization?.trim() ?? ""
  const prefix = "Bearer "
  if (!header.startsWith(prefix)) {
    throw new UnauthorizedException("Metrics scrape requires a bearer token")
  }
  const provided = header.slice(prefix.length)
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new UnauthorizedException("Metrics scrape requires a bearer token")
  }
}
