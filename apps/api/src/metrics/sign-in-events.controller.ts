import { Body, Controller, HttpCode, Post } from "@nestjs/common"
import { ApiOperation, ApiPropertyOptional, ApiProperty, ApiTags } from "@nestjs/swagger"
import { Throttle } from "@nestjs/throttler"
import { IsIn, IsInt, IsOptional, Max, Min } from "class-validator"
import { Public } from "../common/decorators/public.decorator.js"
import { clientGoogleSignInDuration, clientSessionReadyDuration, clientSignInEventsTotal } from "./metrics.registry.js"

const PLATFORMS = ["android", "ios", "web"] as const
const METHODS = ["google", "password", "session"] as const
const OUTCOMES = ["success", "cancelled", "not_enabled", "failed"] as const

export class SignInEventDto {
  @ApiProperty({ enum: PLATFORMS })
  @IsIn(PLATFORMS)
  platform!: (typeof PLATFORMS)[number]

  @ApiProperty({ enum: METHODS, description: "`session` reports how long a signed-in app waited for its profile" })
  @IsIn(METHODS)
  method!: (typeof METHODS)[number]

  @ApiProperty({ enum: OUTCOMES })
  @IsIn(OUTCOMES)
  outcome!: (typeof OUTCOMES)[number]

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120_000)
  durationMs?: number
}

/**
 * Google sign-in happens between the app and Clerk, so this API never sees a failed attempt unless the app says so.
 * Public because a failed sign-in has no session. Accepts fixed words only and stores nothing about the person.
 */
@ApiTags("auth")
@Controller("auth/sign-in-events")
export class SignInEventsController {
  @Public()
  @Post()
  @HttpCode(204)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: "Report a sign-in outcome for monitoring" })
  report(@Body() event: SignInEventDto): void {
    clientSignInEventsTotal.inc({ platform: event.platform, method: event.method, outcome: event.outcome })
    if (event.durationMs === undefined) return
    const seconds = event.durationMs / 1000
    if (event.method === "session") {
      clientSessionReadyDuration.observe({ platform: event.platform }, seconds)
    } else if (event.method === "google" && event.outcome === "success") {
      clientGoogleSignInDuration.observe({ platform: event.platform }, seconds)
    }
  }
}
