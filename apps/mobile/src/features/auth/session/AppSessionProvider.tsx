import { getApiBaseUrl } from "@/lib/env"
import { readOnline, useOnline } from "@/lib/network/NetworkProvider"
import { clearOfflineCopies, readOfflineCopy, saveOfflineCopy } from "@/lib/storage/offline-copy"
import { ApiClientError, isApiClientError, setApiTokenGetter } from "@/services/api/client"
import { profileLoadUserMessage } from "@/services/api/error-messages"
import { getMe, syncUser } from "@/services/api/users"
import {
  canEnterAppHome,
  isAuthenticatedProfile,
  isRequestableRole,
  primaryRoleName,
  type AuthenticatedProfile,
  type RequestableRole,
} from "@/types/user"
import { useAuth, useUser } from "@clerk/expo"
import { useQueryClient } from "@tanstack/react-query"
import { Image } from "expo-image"
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { AppState, type AppStateStatus } from "react-native"
import { reportSignIn } from "../lib/report-sign-in"
import { requestedRoleToSync } from "../lib/requested-role-sync"
import { clearSignupRequestedRole, consumeSignupRequestedRole, peekSignupRequestedRole } from "../lib/signup-intent"
import {
  SESSION_MESSAGES,
  formatIdentityDiagnostics,
  isApiTokenRejectedMessage,
  isProfileRequestCurrent,
  isSessionExpiredMessage,
  isTransientTokenUserMismatch,
  profileMatchesSession,
  readJwtSubject,
  shouldAutoSignOutOnProfile401,
  shouldCommitProfileResponse,
} from "./profile-identity"
import {
  createProfileRefresher,
  profileSessionKey,
  type ProfileRefreshReason,
  type ProfileRefreshResult,
} from "./profile-refresh"

export type AppSessionState =
  | { status: "booting" }
  | { status: "signed_out" }
  | { status: "loading_profile"; message?: string }
  | { status: "ready"; profile: AuthenticatedProfile }
  | { status: "pending"; profile: AuthenticatedProfile }
  | { status: "disabled"; message: string }
  | { status: "error"; message: string }

type AppSessionContextValue = {
  state: AppSessionState
  /**
   * Re-reads the profile. Open screens stay mounted. `resume` is for background work: it does nothing while the
   * last answer is recent. Identity never changes, so effects may depend on it.
   */
  refresh: (reason?: "user" | "resume") => Promise<void>
  signOut: () => Promise<void>
  /** Persist signup role intent while still pending approval. */
  submitRequestedRole: (role: RequestableRole) => Promise<void>
}

const AppSessionContext = createContext<AppSessionContextValue | null>(null)

const MISSING_BEARER_RETRY_MS = 250
const TOKEN_ALIGN_RETRY_MS = 400
const TOKEN_ALIGN_ATTEMPTS = 6
const GET_TOKEN_TIMEOUT_MS = 12_000
const PENDING_POLL_MS = 20_000
/** Used when a 429 carries no Retry-After. Matches the API window. */
const DEFAULT_RATE_LIMIT_WAIT_MS = 60_000
const PROFILE_COPY = "profile"

/** Last profile the server confirmed for this user. It opens the app offline; the API still authorizes every request. */
async function readSavedProfile(clerkUserId: string): Promise<AuthenticatedProfile | null> {
  const saved = await readOfflineCopy<unknown>(clerkUserId, PROFILE_COPY)
  if (!isAuthenticatedProfile(saved)) return null
  return saved.clerkUserId === clerkUserId && saved.isActive && canEnterAppHome(saved) ? saved : null
}

function isDisabledAccountError(error: unknown): boolean {
  if (!isApiClientError(error) || error.statusCode !== 401) {
    return false
  }
  return /disabled/i.test(error.message)
}

function isMissingBearerError(error: unknown): boolean {
  if (!isApiClientError(error) || error.statusCode !== 401) {
    return false
  }
  return /missing bearer token/i.test(error.message)
}

function clerkPhone(
  user:
    | {
        primaryPhoneNumber?: { phoneNumber: string } | null
      }
    | null
    | undefined
): string | undefined {
  const phone = user?.primaryPhoneNumber?.phoneNumber?.trim()
  return phone && phone.length > 0 ? phone : undefined
}

function readClerkRequestedRole(
  user:
    | {
        unsafeMetadata?: Record<string, unknown> | null
      }
    | null
    | undefined
): RequestableRole | null {
  const value = user?.unsafeMetadata?.requestedRole
  return isRequestableRole(value) ? value : null
}

function authLog(scope: "AUTH" | "API" | "ROLE" | "CACHE", message: string): void {
  if (__DEV__) {
    console.log(`[${scope}] ${message}`)
  }
}

/** Enough to tell two ids apart in a development log without printing either. */
function shortId(id: string | null | undefined): string {
  return id ? `…${id.slice(-4)}` : "none"
}

function logIdentity(
  context: string,
  input: {
    expectedClerkUserId: string | null
    tokenSubject: string | null
    profile: AuthenticatedProfile | null
    navigationState: string
  }
): void {
  const { profile } = input
  authLog(
    "AUTH",
    `${context} ${formatIdentityDiagnostics({
      clerkUserId: shortId(input.expectedClerkUserId),
      tokenSubject: shortId(input.tokenSubject),
      profileClerkUserId: shortId(profile?.clerkUserId),
      role: profile ? primaryRoleName(profile) : null,
      status: profile ? (profile.isActive ? (canEnterAppHome(profile) ? "ACTIVE" : "PENDING") : "DISABLED") : null,
      assignments: (profile?.tenantRoles ?? []).filter((r) => r.isActive).length,
      navigationState: input.navigationState,
    })}`
  )
}

/**
 * POST /users/sync returns the bare User row (no permissions / tenantRoles).
 * Merge name/phone/requestedRole only so authorization from GET /users/me is preserved.
 */
async function maybeSyncProfile(
  profile: AuthenticatedProfile,
  clerkFullName: string | null | undefined,
  clerkPhoneNumber: string | undefined,
  clerkRequestedRole: RequestableRole | null
): Promise<AuthenticatedProfile> {
  const nextName = clerkFullName?.trim()
  const patch: { fullName?: string; phone?: string; requestedRole?: RequestableRole } = {}

  if (nextName && nextName !== profile.fullName) {
    patch.fullName = nextName
  }
  if (clerkPhoneNumber && clerkPhoneNumber !== (profile.phone ?? undefined)) {
    patch.phone = clerkPhoneNumber
  }

  const stagedRole = peekSignupRequestedRole() ?? clerkRequestedRole
  const nextRole = requestedRoleToSync(profile, stagedRole)
  if (nextRole) {
    patch.requestedRole = nextRole
  }

  if (!patch.fullName && !patch.phone && !patch.requestedRole) {
    return profile
  }

  try {
    const synced = await syncUser(patch)
    if (patch.requestedRole) {
      consumeSignupRequestedRole()
    }
    return {
      ...profile,
      fullName: synced.fullName ?? profile.fullName,
      phone: synced.phone !== undefined ? synced.phone : profile.phone,
      requestedRole: synced.requestedRole !== undefined ? synced.requestedRole : profile.requestedRole,
    }
  } catch {
    return profile
  }
}

/** Survey photos viewed by one account must not stay on a phone the next account uses. */
function clearPhotoCache(): void {
  void Image.clearMemoryCache().catch(() => undefined)
  void Image.clearDiskCache().catch(() => undefined)
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function getTokenWithTimeout(getToken: () => Promise<string | null>, timeoutMs: number): Promise<string | null> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      getToken(),
      new Promise<null>((resolve) => {
        timeoutId = setTimeout(() => resolve(null), timeoutMs)
      }),
    ])
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId)
    }
  }
}

type ProfileGate =
  | { status: "idle" }
  | { status: "loading"; message?: string }
  | { status: "ready"; profile: AuthenticatedProfile }
  | { status: "pending"; profile: AuthenticatedProfile }
  | { status: "disabled"; message: string }
  | { status: "error"; message: string }

type LoadOptions = {
  allowMissingBearerRetry: boolean
  /** One /users/me refetch with a fresh token when the profile belongs to another Clerk user. */
  allowIdentityRefetch: boolean
  /** Bypass Clerk's token cache on the first attempt (identity refetch). */
  forceFreshToken: boolean
}

export function AppSessionProvider({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, userId: authUserId, sessionId, getToken, signOut: clerkSignOut } = useAuth()
  const { user } = useUser()
  const queryClient = useQueryClient()
  const online = useOnline()
  const [profileGate, setProfileGate] = useState<ProfileGate>({ status: "idle" })
  const requestIdRef = useRef(0)
  const [refresher] = useState(createProfileRefresher)
  const getTokenRef = useRef(getToken)
  const mismatchRefetchRef = useRef<string | null>(null)
  const sessionUserId = authUserId ?? null
  const sessionUserIdRef = useRef<string | null>(sessionUserId)
  const lastCacheOwnerRef = useRef<string | null>(null)
  const [tokenSubject, setTokenSubject] = useState<string | null>(null)
  const sessionKey = profileSessionKey(sessionUserId, sessionId)
  const sessionKeyRef = useRef(sessionKey)
  // Clerk hands out a new `user` object on every resource update, token refreshes included. Only these values
  // matter here, so only a change in them may cause a request.
  const clerkFields = JSON.stringify([user?.fullName ?? null, clerkPhone(user) ?? null, readClerkRequestedRole(user)])
  const userRef = useRef(user)
  // When this session started waiting for its profile. Cleared once the server has answered, so it is reported once.
  const sessionStartedAtRef = useRef<number | null>(null)
  const sentClerkFieldsRef = useRef<string | null>(null)

  useEffect(() => {
    getTokenRef.current = getToken
  }, [getToken])

  useEffect(() => {
    sessionUserIdRef.current = sessionUserId
    sessionKeyRef.current = sessionKey
  }, [sessionUserId, sessionKey])

  useEffect(() => {
    userRef.current = user
  }, [user])

  // Register the token getter as soon as Clerk is loaded so API calls never race.
  useEffect(() => {
    if (!isLoaded) {
      return
    }
    setApiTokenGetter(async (options) => {
      try {
        return await getTokenWithTimeout(
          () => getTokenRef.current(options?.skipCache ? { skipCache: true } : undefined),
          GET_TOKEN_TIMEOUT_MS
        )
      } catch {
        return null
      }
    })
  }, [isLoaded])

  // Server data belongs to one Clerk user: drop every cached query on sign-out or user switch.
  useEffect(() => {
    if (!isLoaded) {
      return
    }
    const owner = isSignedIn ? sessionUserId : null
    if (lastCacheOwnerRef.current !== null && lastCacheOwnerRef.current !== owner) {
      void queryClient.cancelQueries()
      queryClient.clear()
      void clearOfflineCopies(lastCacheOwnerRef.current)
      clearPhotoCache()
      authLog(
        "CACHE",
        `Query cache cleared previousOwner=${shortId(lastCacheOwnerRef.current)} nextOwner=${shortId(owner)}`
      )
    }
    lastCacheOwnerRef.current = owner
  }, [isLoaded, isSignedIn, sessionUserId, queryClient])

  const loadProfile = useCallback(
    async (expectedClerkUserId: string, signal: AbortSignal): Promise<ProfileRefreshResult> => {
      const requestId = ++requestIdRef.current
      let result: ProfileRefreshResult = { confirmed: false }
      const isCurrent = () =>
        !signal.aborted &&
        isProfileRequestCurrent({
          requestId,
          currentRequestId: requestIdRef.current,
          expectedClerkUserId,
          currentClerkUserId: sessionUserIdRef.current,
        })

      // A profile already on screen stays there while it is checked, so open screens (e.g. a survey form after the
      // camera returns) and the sync queue are never unmounted by a loading gate.
      const keepShown = (prev: ProfileGate) =>
        (prev.status === "ready" || prev.status === "pending") && prev.profile.clerkUserId === expectedClerkUserId
      setProfileGate((prev) => (keepShown(prev) || prev.status === "loading" ? prev : { status: "loading" }))
      const failTransient = async (message: string) => {
        const saved = await readSavedProfile(expectedClerkUserId)
        if (!isCurrent()) return
        setProfileGate((prev) =>
          keepShown(prev) ? prev : saved ? { status: "ready", profile: saved } : { status: "error", message }
        )
      }
      if (!(await readOnline())) {
        // Token refresh and /users/me cannot succeed now, so skip their long timeouts.
        await failTransient("You are offline. Connect to the internet to sign in on this device.")
        return result
      }
      authLog("AUTH", `Fetching profile clerkUserId=${shortId(expectedClerkUserId)}`)

      const load = async (opts: LoadOptions): Promise<void> => {
        try {
          let token: string | null = null
          let tokenSubjectFromJwt: string | null = null

          // After Google/SSO setActive, userId can update before the cached JWT rotates.
          // Retries bypass Clerk's token cache so the bearer belongs to the current user.
          for (let attempt = 1; attempt <= TOKEN_ALIGN_ATTEMPTS; attempt += 1) {
            const skipCache = opts.forceFreshToken || attempt > 1
            token = await getTokenWithTimeout(
              () => getTokenRef.current(skipCache ? { skipCache: true } : undefined),
              GET_TOKEN_TIMEOUT_MS
            )
            if (!isCurrent()) {
              return
            }
            if (!token) {
              authLog("AUTH", `No token yet (attempt ${attempt}/${TOKEN_ALIGN_ATTEMPTS})`)
              if (attempt < TOKEN_ALIGN_ATTEMPTS) {
                await delay(TOKEN_ALIGN_RETRY_MS)
                continue
              }
              break
            }
            tokenSubjectFromJwt = readJwtSubject(token)
            if (!isTransientTokenUserMismatch(expectedClerkUserId, tokenSubjectFromJwt)) {
              break
            }
            authLog(
              "AUTH",
              `Token not yet rotated attempt=${attempt} tokenSub=${shortId(tokenSubjectFromJwt)} expected=${shortId(expectedClerkUserId)}`
            )
            if (attempt < TOKEN_ALIGN_ATTEMPTS) {
              await delay(TOKEN_ALIGN_RETRY_MS)
            }
          }

          if (!isCurrent()) {
            return
          }
          if (!token) {
            // Signed in according to Clerk hooks, but no JWT yet — not the same as an expired session.
            authLog("AUTH", "No Clerk session token within timeout")
            await failTransient(
              __DEV__
                ? `${SESSION_MESSAGES.sessionTokenUnavailable} (API: ${getApiBaseUrl()})`
                : SESSION_MESSAGES.sessionTokenUnavailable
            )
            return
          }

          if (isTransientTokenUserMismatch(expectedClerkUserId, tokenSubjectFromJwt)) {
            // Clerk never issued a bearer for the current user: the session itself is not usable.
            logIdentity("Token subject never matched Clerk userId", {
              expectedClerkUserId,
              tokenSubject: tokenSubjectFromJwt,
              profile: null,
              navigationState: "error:session_token_mismatch",
            })
            setProfileGate({ status: "error", message: SESSION_MESSAGES.sessionExpired })
            return
          }

          setTokenSubject(tokenSubjectFromJwt)
          // Use the same bearer for identity check and the API call (no second getToken).
          const loaded = await getMe(token, signal)

          if (!isCurrent()) {
            authLog("CACHE", "Dropped stale profile response")
            return
          }

          if (!profileMatchesSession(loaded.clerkUserId, expectedClerkUserId, tokenSubjectFromJwt)) {
            if (opts.allowIdentityRefetch) {
              logIdentity("Profile identity mismatch — clearing profile and refetching", {
                expectedClerkUserId,
                tokenSubject: tokenSubjectFromJwt,
                profile: loaded,
                navigationState: "loading_profile:identity_refetch",
              })
              setTokenSubject(null)
              setProfileGate({ status: "loading", message: SESSION_MESSAGES.identityRefreshing })
              await load({ ...opts, allowIdentityRefetch: false, forceFreshToken: true })
              return
            }
            logIdentity("Profile identity mismatch persists after refetch", {
              expectedClerkUserId,
              tokenSubject: tokenSubjectFromJwt,
              profile: loaded,
              navigationState: "error:identity_mismatch",
            })
            setProfileGate({ status: "error", message: SESSION_MESSAGES.identityMismatch })
            return
          }

          result = { confirmed: true }
          if (sessionStartedAtRef.current !== null) {
            const durationMs = Date.now() - sessionStartedAtRef.current
            sessionStartedAtRef.current = null
            reportSignIn({ method: "session", outcome: "success", durationMs })
          }
          const clerkUser = userRef.current
          const phone = clerkPhone(clerkUser)
          const role = readClerkRequestedRole(clerkUser)
          sentClerkFieldsRef.current = JSON.stringify([clerkUser?.fullName ?? null, phone ?? null, role])
          const profile = await maybeSyncProfile(loaded, clerkUser?.fullName, phone, role)

          if (
            !shouldCommitProfileResponse({
              requestId,
              currentRequestId: requestIdRef.current,
              expectedClerkUserId,
              currentClerkUserId: sessionUserIdRef.current,
              profileClerkUserId: profile.clerkUserId,
            })
          ) {
            authLog("CACHE", "Dropped stale profile after sync")
            return
          }

          if (!profile.isActive) {
            setProfileGate({
              status: "disabled",
              message: "Your account has been disabled. Please contact the system administrator.",
            })
            return
          }

          const enterHome = canEnterAppHome(profile)
          logIdentity("Profile resolved", {
            expectedClerkUserId,
            tokenSubject: tokenSubjectFromJwt,
            profile,
            navigationState: enterHome ? "ready" : "pending",
          })

          if (enterHome) {
            void saveOfflineCopy(expectedClerkUserId, PROFILE_COPY, profile)
            setProfileGate({ status: "ready", profile })
          } else {
            setProfileGate({ status: "pending", profile })
          }
        } catch (error) {
          if (!isCurrent()) {
            return
          }
          if (isDisabledAccountError(error)) {
            setProfileGate({
              status: "disabled",
              message:
                error instanceof ApiClientError
                  ? error.message
                  : "Your account has been disabled. Please contact the system administrator.",
            })
            return
          }
          if (opts.allowMissingBearerRetry && isMissingBearerError(error)) {
            await delay(MISSING_BEARER_RETRY_MS)
            if (!isCurrent()) {
              return
            }
            await load({ ...opts, allowMissingBearerRetry: false })
            return
          }
          if (isApiClientError(error) && error.statusCode === 401) {
            const message = error.message
            authLog("AUTH", `401 from profile load message=${message}`)
            // Never auto-sign-out here: Google SSO was succeeding then bouncing to Login
            // because account-resolution 401s triggered clerkSignOut().
            if (shouldAutoSignOutOnProfile401(message)) {
              requestIdRef.current += 1
              mismatchRefetchRef.current = null
              setTokenSubject(null)
              setProfileGate({ status: "idle" })
              await clerkSignOut()
              return
            }
            // Preserve Nest business copy (disabled / email linked / resolve failures).
            // Map generic JWT verification failures — do not treat every 401 as "session expired".
            const nextMessage = !message
              ? SESSION_MESSAGES.apiTokenRejected
              : isSessionExpiredMessage(message)
                ? SESSION_MESSAGES.sessionExpired
                : isApiTokenRejectedMessage(message)
                  ? SESSION_MESSAGES.apiTokenRejected
                  : message
            setProfileGate({
              status: "error",
              message: nextMessage,
            })
            return
          }
          if (isApiClientError(error) && error.statusCode === 429) {
            result = { confirmed: false, retryAfterMs: error.retryAfterMs ?? DEFAULT_RATE_LIMIT_WAIT_MS }
          }
          const status = isApiClientError(error) ? ` status=${error.statusCode}` : ""
          const detail = error instanceof Error ? error.message : String(error)
          authLog("API", `Profile load failed${status} detail=${detail}`)
          const userMessage = isApiClientError(error)
            ? profileLoadUserMessage(error)
            : SESSION_MESSAGES.profileUnavailable
          if (
            isApiClientError(error) &&
            error.kind !== "network" &&
            error.kind !== "timeout" &&
            error.statusCode < 500 &&
            error.statusCode !== 429
          ) {
            setProfileGate((prev) => (keepShown(prev) ? prev : { status: "error", message: userMessage }))
            return
          }
          await failTransient(
            __DEV__ && isApiClientError(error) && (error.kind === "network" || error.kind === "timeout")
              ? `${userMessage} (API: ${getApiBaseUrl()})`
              : userMessage
          )
        }
      }

      await load({ allowMissingBearerRetry: true, allowIdentityRefetch: true, forceFreshToken: false })
      return result
    },
    [clerkSignOut]
  )

  const requestProfile = useCallback(
    (reason: ProfileRefreshReason): Promise<void> => {
      const clerkUserId = sessionUserIdRef.current
      const key = sessionKeyRef.current
      if (!clerkUserId || !key) return Promise.resolve()
      return refresher.request(key, reason, (signal) => loadProfile(clerkUserId, signal))
    },
    [refresher, loadProfile]
  )

  useEffect(() => () => refresher.reset(), [refresher])

  useEffect(() => {
    if (!isLoaded) {
      return
    }
    if (!isSignedIn || !sessionKey) {
      requestIdRef.current += 1
      refresher.reset()
      mismatchRefetchRef.current = null
      // Defer setState — same pattern as fetchProfile — to satisfy react-hooks/set-state-in-effect.
      // signOut() already clears profile synchronously before Clerk signs out.
      const timer = setTimeout(() => {
        setTokenSubject(null)
        setProfileGate({ status: "idle" })
        authLog("AUTH", "Signed out — profile cleared")
      }, 0)
      return () => {
        clearTimeout(timer)
      }
    }

    sessionStartedAtRef.current = Date.now()
    // Defer so profile fetch setState is not synchronous inside the effect body.
    const timer = setTimeout(() => {
      void requestProfile("session")
    }, 0)
    return () => {
      clearTimeout(timer)
    }
  }, [isLoaded, isSignedIn, sessionKey, refresher, requestProfile])

  // A name, phone number or role request that changed in Clerk is copied to the application account.
  const profileShown = profileGate.status === "ready" || profileGate.status === "pending"
  useEffect(() => {
    if (!profileShown || sentClerkFieldsRef.current === null || sentClerkFieldsRef.current === clerkFields) return
    const timer = setTimeout(() => void requestProfile("user"), 0)
    return () => clearTimeout(timer)
  }, [profileShown, clerkFields, requestProfile])

  // A profile opened from the saved copy is confirmed as soon as the connection returns.
  const wasOnlineRef = useRef(online)
  useEffect(() => {
    const returned = online && !wasOnlineRef.current
    wasOnlineRef.current = online
    if (!returned || !isLoaded || !isSignedIn || !sessionUserId) return
    const timer = setTimeout(() => void requestProfile("resume"), 0)
    return () => clearTimeout(timer)
  }, [online, isLoaded, isSignedIn, sessionUserId, requestProfile])

  // Refetch application user when returning to foreground so role changes apply without reinstall.
  useEffect(() => {
    if (!isLoaded || !isSignedIn || !sessionUserId) {
      return
    }
    const onChange = (next: AppStateStatus) => {
      if (next === "active") {
        void requestProfile("resume")
      }
    }
    const sub = AppState.addEventListener("change", onChange)
    return () => {
      sub.remove()
    }
  }, [isLoaded, isSignedIn, sessionUserId, requestProfile])

  // While awaiting admin approval, poll so PENDING → ACTIVE does not require reinstall.
  useEffect(() => {
    if (profileGate.status !== "pending" || !online) {
      return
    }
    authLog("AUTH", `Pending poll started intervalMs=${PENDING_POLL_MS}`)
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void requestProfile("poll")
    }, PENDING_POLL_MS)
    return () => {
      clearInterval(timer)
    }
  }, [profileGate.status, online, requestProfile])

  // Clerk user id changed after a profile was loaded — clear it and refetch once, then error.
  useEffect(() => {
    if (!isLoaded || !isSignedIn || !sessionUserId) {
      return
    }
    if (profileGate.status !== "ready" && profileGate.status !== "pending") {
      return
    }
    if (profileMatchesSession(profileGate.profile.clerkUserId, sessionUserId, tokenSubject)) {
      mismatchRefetchRef.current = null
      return
    }

    const mismatchKey = `${profileGate.profile.clerkUserId}->${sessionUserId}`
    if (mismatchRefetchRef.current === mismatchKey) {
      logIdentity("Loaded profile still belongs to another Clerk user", {
        expectedClerkUserId: sessionUserId,
        tokenSubject,
        profile: profileGate.profile,
        navigationState: "error:identity_mismatch",
      })
      setProfileGate({ status: "error", message: SESSION_MESSAGES.identityMismatch })
      return
    }

    mismatchRefetchRef.current = mismatchKey
    logIdentity("Clerk userId changed under a loaded profile — refetching", {
      expectedClerkUserId: sessionUserId,
      tokenSubject,
      profile: profileGate.profile,
      navigationState: "loading_profile:identity_refetch",
    })
    setProfileGate({ status: "loading", message: SESSION_MESSAGES.identityRefreshing })
    void requestProfile("session")
  }, [isLoaded, isSignedIn, sessionUserId, tokenSubject, profileGate, requestProfile])

  const state: AppSessionState = useMemo(() => {
    if (!isLoaded) {
      return { status: "booting" }
    }
    if (!isSignedIn) {
      return { status: "signed_out" }
    }
    if (!sessionUserId) {
      return { status: "loading_profile" }
    }
    if (profileGate.status === "idle") {
      return { status: "loading_profile" }
    }
    if (profileGate.status === "loading") {
      return profileGate.message
        ? { status: "loading_profile", message: profileGate.message }
        : { status: "loading_profile" }
    }
    if (profileGate.status === "ready" || profileGate.status === "pending") {
      // Never expose a profile that belongs to a different Clerk user than the live session.
      if (!profileMatchesSession(profileGate.profile.clerkUserId, sessionUserId, tokenSubject)) {
        return { status: "loading_profile", message: SESSION_MESSAGES.identityRefreshing }
      }
      return { status: profileGate.status, profile: profileGate.profile }
    }
    if (profileGate.status === "disabled") {
      return { status: "disabled", message: profileGate.message }
    }
    return { status: "error", message: profileGate.message }
  }, [isLoaded, isSignedIn, profileGate, sessionUserId, tokenSubject])

  const signOut = useCallback(async () => {
    const owner = sessionUserIdRef.current
    const key = sessionKeyRef.current
    requestIdRef.current += 1
    mismatchRefetchRef.current = null
    sessionUserIdRef.current = null
    sessionKeyRef.current = null
    refresher.reset()
    clearSignupRequestedRole()
    setTokenSubject(null)
    setProfileGate({ status: "idle" })
    await queryClient.cancelQueries()
    queryClient.clear()
    // Downloaded data goes. Unsent work stays, stored under this user's id only.
    if (owner) await clearOfflineCopies(owner)
    authLog("AUTH", "Sign out — profile, request generation and query cache cleared")
    try {
      await clerkSignOut()
    } catch (error) {
      // Clerk kept the session, so the account has to open again instead of loading forever.
      sessionUserIdRef.current = owner
      sessionKeyRef.current = key
      void requestProfile("user")
      throw error
    }
  }, [clerkSignOut, queryClient, refresher, requestProfile])

  const submitRequestedRole = useCallback(async (role: RequestableRole) => {
    if (!isRequestableRole(role)) {
      return
    }
    try {
      const synced = await syncUser({ requestedRole: role })
      consumeSignupRequestedRole()
      setProfileGate((prev) => {
        if (prev.status !== "pending" && prev.status !== "ready") {
          return prev
        }
        return {
          ...prev,
          profile: {
            ...prev.profile,
            requestedRole: synced.requestedRole ?? role,
          },
        }
      })
      authLog("ROLE", `requestedRole synced=${role}`)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      authLog("ROLE", `requestedRole sync failed detail=${detail}`)
      throw error
    }
  }, [])

  const clerkRef = useRef({ isLoaded, isSignedIn })
  useEffect(() => {
    clerkRef.current = { isLoaded, isSignedIn }
  }, [isLoaded, isSignedIn])

  const refresh = useCallback(
    async (reason: "user" | "resume" = "user") => {
      if (!clerkRef.current.isLoaded) {
        return
      }
      if (!clerkRef.current.isSignedIn || !sessionUserIdRef.current) {
        // Retry with no usable Clerk session → signed-out path (index redirects to login).
        requestIdRef.current += 1
        mismatchRefetchRef.current = null
        setTokenSubject(null)
        setProfileGate({ status: "idle" })
        authLog("AUTH", "Retry with no Clerk session — clearing profile gate")
        return
      }
      await requestProfile(reason)
    },
    [requestProfile]
  )

  const value = useMemo(
    () => ({
      state,
      refresh,
      signOut,
      submitRequestedRole,
    }),
    [state, refresh, signOut, submitRequestedRole]
  )

  return <AppSessionContext.Provider value={value}>{children}</AppSessionContext.Provider>
}

export function useAppSession(): AppSessionContextValue {
  const ctx = useContext(AppSessionContext)
  if (!ctx) {
    throw new Error("useAppSession must be used within AppSessionProvider")
  }
  return ctx
}
