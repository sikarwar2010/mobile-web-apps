import { Controller, Get, NotFoundException } from "@nestjs/common"
import { ApiOperation, ApiTags } from "@nestjs/swagger"
import { Throttle } from "@nestjs/throttler"
import { Public } from "../common/decorators/public.decorator.js"
import { looksLikeStorageKey } from "../surveys/survey-photo-urls.js"

/**
 * Closed object-key proxy. Household photographs are no longer reachable by object key.
 * Excel Parcel Images use HMAC `GET /photos/access/:id`. Convex `/api/storage/{id}` URLs
 * remain classified by `isConvexHostedUrl` during ETL only.
 */
@ApiTags("storage")
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@Controller("api/storage")
export class PublicStorageController {
  @Public()
  @Get("*path")
  @ApiOperation({
    summary: "Closed. Object-key streaming is disabled; returns 404 for every request.",
  })
  streamByObjectKey(): never {
    throw new NotFoundException("Storage object not found")
  }
}

/** Same bucket also holds import workbooks and report exports (owner PII); never stream those here. */
const PRIVATE_KEY_PREFIXES = ["imports/", "exports/"]
const PUBLIC_IMAGE_EXTENSION = /\.(jpe?g|png|webp|heic)$/i

/**
 * Classification helper retained for tests and ETL. The HTTP route no longer streams these keys.
 */
export function isPublicImageKey(objectKey: string): boolean {
  if (!looksLikeStorageKey(objectKey)) return false
  const lower = objectKey.toLowerCase()
  if (PRIVATE_KEY_PREFIXES.some(prefix => lower.startsWith(prefix))) return false
  return PUBLIC_IMAGE_EXTENSION.test(objectKey)
}
