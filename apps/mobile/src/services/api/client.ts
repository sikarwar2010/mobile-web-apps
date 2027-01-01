import { ApiUrlConfigurationError, getApiBaseUrl } from "@/lib/env"
import { randomUUID } from "expo-crypto"
import { fetch as expoFetch } from "expo/fetch"
import { friendlyHttpMessage } from "./error-messages"
import { parseRetryAfterMs } from "./retry"

export type ApiEnvelope<T> = {
  success: boolean
  message: string
  data: T
  errors: unknown[] | null
}

function normalizeApiErrors(errors: unknown[] | null | undefined): string[] | null {
  if (!errors?.length) return null
  const messages = errors
    .map((item) => {
      if (typeof item === "string") return item
      if (typeof item === "object" && item !== null && "message" in item) {
        const message = (item as { message: unknown }).message
        return typeof message === "string" ? message : null
      }
      return null
    })
    .filter((message): message is string => Boolean(message && message.trim()))
  return messages.length > 0 ? messages : null
}

type TokenGetter = (options?: { skipCache?: boolean }) => Promise<string | null>

let tokenGetter: TokenGetter | null = null

const DEFAULT_TIMEOUT_MS = 30_000

/**
 * Register a Clerk (or other) session token provider for authenticated requests.
 * Call once from the auth layer when it is wired up.
 */
export function setApiTokenGetter(getter: TokenGetter): void {
  tokenGetter = getter
}

export class ApiClientError extends Error {
  readonly statusCode: number
  readonly errors: string[] | null
  readonly kind: "http" | "network" | "timeout" | "parse" | "config"
  /** How long the server asked callers to wait. Only set on 429 and 503. */
  readonly retryAfterMs: number | null

  constructor(
    message: string,
    statusCode: number,
    errors: string[] | null = null,
    kind: ApiClientError["kind"] = "http",
    retryAfterMs: number | null = null
  ) {
    super(message)
    this.name = "ApiClientError"
    this.statusCode = statusCode
    this.errors = errors
    this.kind = kind
    this.retryAfterMs = retryAfterMs
  }
}

export function isApiClientError(error: unknown): error is ApiClientError {
  return error instanceof ApiClientError
}

export function getApiErrorMessage(error: unknown, fallback = "Something went wrong"): string {
  if (isApiClientError(error)) {
    if (error.errors?.length) {
      return error.errors.join("; ")
    }
    return error.message || fallback
  }
  if (error instanceof Error && error.message) {
    return error.message
  }
  return fallback
}

async function buildHeaders(
  init?: HeadersInit,
  body?: RequestInit["body"],
  options?: { skipCache?: boolean }
): Promise<Headers> {
  const headers = new Headers(init)
  // Multipart bodies need the runtime-generated boundary header.
  if (!headers.has("Content-Type") && !(body instanceof FormData)) {
    headers.set("Content-Type", "application/json")
  }
  // Random per attempt. The API writes it to its logs, so a failed request can be traced without personal data.
  if (!headers.has("X-Request-Id")) headers.set("X-Request-Id", randomUUID())
  // Prefer an explicit Authorization header (one-token profile loads) over a second getToken().
  if (!headers.has("Authorization") && tokenGetter) {
    const token = await tokenGetter(options?.skipCache ? { skipCache: true } : undefined)
    if (token) {
      headers.set("Authorization", `Bearer ${token}`)
    }
  }
  return headers
}

function isDisabledAccountMessage(message: string): boolean {
  return /disabled/i.test(message)
}

function resolveUrl(path: string): string {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path
  }
  let base: string
  try {
    base = getApiBaseUrl()
  } catch (error) {
    const message =
      error instanceof ApiUrlConfigurationError
        ? error.message
        : "API URL is not configured for this build. Set EXPO_PUBLIC_API_URL to an HTTPS endpoint."
    // status 0 + kind network would hide config bugs as "server unavailable".
    throw new ApiClientError(message, 0, null, "config")
  }
  if (!base) {
    throw new ApiClientError(
      "API URL is not configured for this build. Set EXPO_PUBLIC_API_URL to an HTTPS endpoint.",
      0,
      null,
      "config"
    )
  }
  const normalized = path.startsWith("/") ? path : `/${path}`
  return `${base}${normalized}`
}

async function parseEnvelope<T>(response: Response): Promise<T> {
  const retryAfterMs =
    response.status === 429 || response.status === 503 ? parseRetryAfterMs(response.headers.get("Retry-After")) : null
  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new ApiClientError(`Invalid response from server (${response.status})`, response.status, null, "parse", retryAfterMs)
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("success" in body) ||
    typeof (body as ApiEnvelope<unknown>).success !== "boolean"
  ) {
    if (!response.ok) {
      throw new ApiClientError(friendlyHttpMessage(response.status, ""), response.status, null, "http", retryAfterMs)
    }
    return body as T
  }

  const envelope = body as ApiEnvelope<T>
  if (!envelope.success || !response.ok) {
    throw new ApiClientError(
      friendlyHttpMessage(response.status, envelope.message || ""),
      response.status,
      normalizeApiErrors(envelope.errors),
      "http",
      retryAfterMs
    )
  }
  return envelope.data
}

/** `?a=1&b=2`, leaving out empty values. */
export function toQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue
    search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ""
}

type FetchImpl = (
  url: string,
  init: { method?: string; headers: Headers; body?: BodyInit | null; signal: AbortSignal }
) => Promise<Response>

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl: FetchImpl = fetch
): Promise<T> {
  const controller = new AbortController()
  let timedOut = false
  const timeoutId = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const callerSignal = init.signal
  const onCallerAbort = () => controller.abort()
  if (callerSignal?.aborted) controller.abort()
  else callerSignal?.addEventListener("abort", onCallerAbort)

  const send = async (skipCache: boolean) => {
    const headers = await buildHeaders(init.headers, init.body, { skipCache })
    if (skipCache && tokenGetter) {
      const token = await tokenGetter({ skipCache: true })
      if (token) headers.set("Authorization", `Bearer ${token}`)
    }
    const response = await fetchImpl(resolveUrl(path), {
      ...init,
      headers,
      signal: controller.signal,
    })
    return parseEnvelope<T>(response)
  }

  try {
    try {
      return await send(false)
    } catch (error) {
      if (
        isApiClientError(error) &&
        error.statusCode === 401 &&
        !isDisabledAccountMessage(error.message) &&
        tokenGetter
      ) {
        return await send(true)
      }
      throw error
    }
  } catch (error) {
    // A body cut off by the timeout surfaces as a parse error, so the timeout is checked first.
    if (isApiClientError(error) && !(timedOut && error.kind === "parse")) {
      throw error
    }
    if (callerSignal?.aborted && !timedOut) {
      throw error
    }
    if (timedOut || (error instanceof Error && error.name === "AbortError")) {
      throw new ApiClientError("The request timed out. Check your connection and try again.", 0, null, "timeout")
    }
    throw new ApiClientError(
      "Unable to reach the server. Check your internet connection and try again.",
      0,
      null,
      "network"
    )
  } finally {
    clearTimeout(timeoutId)
    callerSignal?.removeEventListener("abort", onCallerAbort)
  }
}

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  return apiRequest<T>(path, { method: "GET", signal })
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

export async function apiPatch<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: "PATCH",
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

export async function apiDelete<T>(path: string): Promise<T> {
  return apiRequest<T>(path, { method: "DELETE" })
}

const UPLOAD_TIMEOUT_MS = 90_000

/** Multipart upload via `expo/fetch`, which encodes `expo-file-system` `File` parts (name + MIME type). */
export async function apiPostForm<T>(path: string, form: FormData): Promise<T> {
  return apiRequest<T>(path, { method: "POST", body: form }, UPLOAD_TIMEOUT_MS, expoFetch)
}

/** Multipart replacement. Same transport as upload, PUT so the server updates one photo row. */
export async function apiPutForm<T>(path: string, form: FormData): Promise<T> {
  return apiRequest<T>(path, { method: "PUT", body: form }, UPLOAD_TIMEOUT_MS, expoFetch)
}

/** Absolute URL for authenticated binary GETs (e.g. `expo-image` sources with an Authorization header). */
export function apiUrl(path: string): string {
  return resolveUrl(path)
}

export async function getApiAuthHeader(): Promise<Record<string, string>> {
  const token = tokenGetter ? await tokenGetter() : null
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/** The server could not answer right now. Says nothing about permissions, so stored data may be shown meanwhile. */
export function isTemporaryFailure(error: unknown): boolean {
  return isRetryableNetworkError(error) || (isApiClientError(error) && [429, 502, 503, 504].includes(error.statusCode))
}

/** Network or timeout failure — the request never reached a server decision, so it is safe to retry later. */
export function isRetryableNetworkError(error: unknown): boolean {
  return isApiClientError(error) && (error.kind === "network" || error.kind === "timeout")
}
