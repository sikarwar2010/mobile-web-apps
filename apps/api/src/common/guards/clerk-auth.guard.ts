import { TokenVerificationError } from "@clerk/backend/errors"
import { CanActivate, ExecutionContext, Injectable, Logger, UnauthorizedException } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import { Reflector } from "@nestjs/core"
import {
  classifyClerkBackendError,
  ClerkIdentityService,
  type LocalUserRecord,
} from "../../users/clerk-identity.service.js"
import { IS_PUBLIC_KEY } from "../decorators/public.decorator.js"
import type { AuthenticatedUser } from "../interfaces/authenticated-user.interface.js"
import { authRejectionsTotal, clerkProfileSyncDuration, profileLoadDuration } from "../../metrics/metrics.registry.js"
import { withClerkRateLimitRetry } from "../../users/clerk-api-retry.js"
import { resolveClerkEmailVerification } from "./clerk-email-verification.js"
import {
  classifyTokenVerificationError,
  clerkClientFor,
  clerkInstances,
  formatSessionTokenDiagnostics,
  sessionTokenDiagnostics,
  unauthorizedMessageForVerifyKind,
  type ClerkInstance,
  type SessionTokenDiagnostics,
} from "./clerk-instance.js"
import { verifyRequestToken } from "./request-token.js"

/** How long a verified local profile may be reused before Clerk and lastLoginAt are refreshed. */
export const CLERK_PROFILE_SYNC_TTL_MS = 60_000

/**
 * Clerk `users.getUser` and the `lastLoginAt` write run on this interval, not on every autosave.
 * JWT verification and permission loading still happen on every request.
 */
export function shouldSyncClerkProfile(input: {
  isActive: boolean
  email: string | null
  lastLoginAt: Date | null
  nowMs: number
  ttlMs: number
}): boolean {
  if (!input.isActive) {
    return true
  }
  if (!input.lastLoginAt) {
    return true
  }
  if (!input.email || input.email.endsWith("@clerk.local")) {
    return true
  }
  return input.nowMs - input.lastLoginAt.getTime() >= input.ttlMs
}

type ClerkProfile = Awaited<ReturnType<ReturnType<typeof clerkClientFor>["users"]["getUser"]>>

const DISABLED_MESSAGE = "Your account has been disabled. Please contact the system administrator."

/** Decode JWT payload claims for safe failure logs only. Never trust for authorization. */
function peekSessionTokenClaims(token: string): SessionTokenDiagnostics {
  const segment = token.split(".")[1]
  if (!segment) {
    return { iss: null, azp: null, sub: null, sid: null }
  }
  try {
    const padded = segment.replace(/-/g, "+").replace(/_/g, "/")
    const json = Buffer.from(padded, "base64").toString("utf8")
    const parsed: unknown = JSON.parse(json)
    if (typeof parsed !== "object" || parsed === null) {
      return { iss: null, azp: null, sub: null, sid: null }
    }
    return sessionTokenDiagnostics(parsed)
  } catch {
    return { iss: null, azp: null, sub: null, sid: null }
  }
}

@Injectable()
export class ClerkAuthGuard implements CanActivate {
  private readonly logger = new Logger(ClerkAuthGuard.name)
  private readonly instances: ClerkInstance[]
  private readonly profileFetches = new Map<string, Promise<ClerkProfile>>()

  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService,
    private readonly identity: ClerkIdentityService
  ) {
    this.instances = clerkInstances(this.configService)
    this.logger.log(`Clerk JWT instances: ${this.instances.map(instance => instance.name).join(", ") || "none"}`)
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ])
    if (isPublic) return true

    const request = context.switchToHttp().getRequest<{
      headers: { authorization?: string }
      user?: AuthenticatedUser
    }>()

    const authHeader = request.headers.authorization
    if (!authHeader?.startsWith("Bearer ")) {
      authRejectionsTotal.inc({ reason: "missing_token" })
      throw new UnauthorizedException("Missing Bearer token")
    }

    const token = authHeader.slice(7)
    const nodeEnv = this.configService.get<string>("NODE_ENV") ?? "development"
    const allowDevAuth = this.configService.get<string>("ALLOW_DEV_AUTH") === "true"
    const devMode = nodeEnv !== "production" && allowDevAuth

    // Local ETL / scripts: Authorization: Bearer dev  + x-dev-clerk-user-id
    // or Authorization: Bearer dev:<clerkUserId>
    if (devMode) {
      const headerDevUserId = (request.headers as Record<string, string | string[] | undefined>)["x-dev-clerk-user-id"]
      const fromHeader = Array.isArray(headerDevUserId) ? headerDevUserId[0] : headerDevUserId
      const fromBearer = token.startsWith("dev:") ? token.slice(4).trim() : token === "dev" ? fromHeader : undefined
      const resolvedDevUserId = (fromBearer || fromHeader)?.trim()
      if (resolvedDevUserId) {
        request.user = await this.identity.resolveLocalUser({
          clerkUserId: resolvedDevUserId,
          email: `${resolvedDevUserId}@dev.local`,
          fullName: "Dev User",
          phone: null,
          profileFetched: true,
        })
        return true
      }
    }

    if (this.instances.length === 0) {
      throw new UnauthorizedException("CLERK_SECRET_KEY is not configured")
    }

    let clerkUserId = ""
    let email = ""
    let fullName = "User"
    let phone: string | null = null
    let profileFetched = false
    let emailVerified = false
    let verificationDetail = "clerkProfile=unavailable"
    let matched: ClerkInstance | null = null

    const configuredSkew = this.configService.get<number>("CLERK_CLOCK_SKEW_MS")
    const clockSkewInMs =
      typeof configuredSkew === "number" && Number.isFinite(configuredSkew) ? configuredSkew : 30_000

    let lastVerifyError: unknown
    let lastVerifyKind: ReturnType<typeof classifyTokenVerificationError> = "invalid"
    for (const instance of this.instances) {
      try {
        const payload = await verifyRequestToken(request, token, instance, clockSkewInMs)
        if (!payload.sub) throw new UnauthorizedException("Invalid token subject")
        clerkUserId = payload.sub
        matched = instance
        break
      } catch (err) {
        // Authorized-party rejection is definitive for this token; do not try other instances.
        if (err instanceof UnauthorizedException && /authorized party/i.test(err.message)) {
          const peeked = peekSessionTokenClaims(token)
          this.logger.warn(
            `JWT verification failed kind=authorized_party reason=azp_not_allowlisted ` +
              `instance=${instance.name} ${formatSessionTokenDiagnostics(peeked)}`
          )
          authRejectionsTotal.inc({ reason: "authorized_party" })
          throw err
        }
        lastVerifyError = err
        lastVerifyKind = classifyTokenVerificationError(err)
      }
    }

    if (!matched) {
      const peeked = peekSessionTokenClaims(token)
      const reason =
        lastVerifyError instanceof TokenVerificationError
          ? lastVerifyError.reason
          : lastVerifyError instanceof Error
            ? lastVerifyError.message
            : String(lastVerifyError)
      this.logger.warn(
        `JWT verification failed kind=${lastVerifyKind} reason=${reason} ${formatSessionTokenDiagnostics(peeked)}`
      )
      authRejectionsTotal.inc({ reason: lastVerifyKind })
      throw new UnauthorizedException(unauthorizedMessageForVerifyKind(lastVerifyKind))
    }

    const preview = await this.identity.findByClerkUserId(clerkUserId)
    if (preview && !preview.isActive) {
      authRejectionsTotal.inc({ reason: "disabled" })
      throw new UnauthorizedException(DISABLED_MESSAGE)
    }
    const syncProfile = shouldSyncClerkProfile({
      isActive: preview?.isActive ?? false,
      email: preview?.email ?? null,
      lastLoginAt: preview?.lastLoginAt ?? null,
      nowMs: Date.now(),
      ttlMs: CLERK_PROFILE_SYNC_TTL_MS,
    })

    const syncKey = `${matched.name}:${clerkUserId}`
    const startsSync = syncProfile && !this.profileFetches.has(syncKey)
    try {
      if (syncProfile) {
        try {
          const clerkUser = await this.fetchClerkProfile(matched, clerkUserId, syncKey)
          if (clerkUser.banned) {
            await this.rejectConfirmedClerkAbsence(preview, clerkUserId, "clerk.banned")
          }
          const verification = resolveClerkEmailVerification(clerkUser)
          email = verification.email
          emailVerified = verification.verified
          verificationDetail =
            `emailStatus=${verification.primaryStatus} emailStrategy=${verification.primaryStrategy} ` +
            `providers=${verification.providers.join(",") || "none"} via=${verification.via} instance=${matched.name}`
          fullName =
            [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ").trim() ||
            clerkUser.username ||
            email ||
            "User"
          phone = clerkUser.primaryPhoneNumber?.phoneNumber ?? null
          profileFetched = Boolean(email)
        } catch (err) {
          if (err instanceof UnauthorizedException) {
            throw err
          }
          const kind = classifyClerkBackendError(err)
          this.logger.warn(`Failed to fetch Clerk user ${clerkUserId} (${matched.name}) kind=${kind}: ${String(err)}`)
          if (kind === "not_found") {
            await this.rejectConfirmedClerkAbsence(preview, clerkUserId, "clerk.user.missing")
          }
          // 429 / 5xx / network: keep a local active account; first login cannot create without a profile.
        }
      }

      const stopProfile = profileLoadDuration.startTimer()
      request.user = await this.identity
        .resolveLocalUser({
          clerkUserId,
          email,
          fullName,
          phone,
          profileFetched,
          emailVerified,
          verificationDetail,
          touchLogin: syncProfile,
          existing: preview,
          clerkInstance: matched.name,
        })
        .catch((error: unknown) => {
          stopProfile({ outcome: "error" })
          authRejectionsTotal.inc({ reason: "profile_unavailable" })
          throw error
        })
      stopProfile({ outcome: "ok" })
      return true
    } finally {
      if (startsSync) this.profileFetches.delete(syncKey)
    }
  }

  /**
   * A screen sends several requests at once and all of them find the same stale profile, so they share one Clerk call.
   * The request that started it forgets it after saving the profile: from then on the database row is fresh, and the
   * next refresh asks Clerk again.
   */
  private fetchClerkProfile(instance: ClerkInstance, clerkUserId: string, syncKey: string): Promise<ClerkProfile> {
    const running = this.profileFetches.get(syncKey)
    if (running) return running
    const stop = clerkProfileSyncDuration.startTimer()
    const started = withClerkRateLimitRetry(() => clerkClientFor(instance.secretKey).users.getUser(clerkUserId)).then(
      user => {
        stop({ outcome: "ok" })
        return user
      },
      (error: unknown) => {
        stop({ outcome: classifyClerkBackendError(error) })
        throw error
      }
    )
    this.profileFetches.set(syncKey, started)
    return started
  }

  private async rejectConfirmedClerkAbsence(
    preview: LocalUserRecord | null,
    clerkUserId: string,
    source: string
  ): Promise<never> {
    if (preview?.isActive) {
      await this.identity.deactivateConfirmedClerkAbsence(preview, source)
    }
    this.logger.warn(`Clerk identity unavailable clerkUserId=${clerkUserId} source=${source}`)
    throw new UnauthorizedException(DISABLED_MESSAGE)
  }
}
