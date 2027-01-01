/**
 * Loads the Google Maps JavaScript API once per page, on first use. Only the few members the app calls are typed, so
 * no extra type package is needed.
 */
export type LatLng = { lat: number; lng: number }
export type GoogleMap = { setCenter(point: LatLng): void }
export type GoogleMarker = { setPosition(point: LatLng): void; setMap(map: GoogleMap | null): void }
export type GoogleMapsApi = {
  Map: new (element: HTMLElement, options: Record<string, unknown>) => GoogleMap
  Marker: new (options: Record<string, unknown>) => GoogleMarker
}

/** `rejected`: Google refused the key (restriction, billing, disabled API). `network`: the script did not arrive. */
export class GoogleMapsError extends Error {
  readonly reason: "rejected" | "network"
  constructor(reason: "rejected" | "network") {
    super(`Google Maps is not available (${reason})`)
    this.reason = reason
  }
}

type MapsWindow = Window & {
  google?: { maps?: GoogleMapsApi }
  gm_authFailure?: () => void
  __surveyMapsReady?: () => void
}

const LOAD_TIMEOUT_MS = 20_000

let loading: Promise<GoogleMapsApi> | null = null
let rejected = false
const rejectionListeners = new Set<() => void>()

/** Google checks the key only after a map was drawn, so a refusal can arrive late. Returns the unsubscribe function. */
export function onGoogleMapsRejected(listener: () => void): () => void {
  rejectionListeners.add(listener)
  return () => rejectionListeners.delete(listener)
}

export function loadGoogleMaps(apiKey: string): Promise<GoogleMapsApi> {
  if (rejected) return Promise.reject(new GoogleMapsError("rejected"))
  loading ??= insertScript(apiKey).catch((error: unknown) => {
    // A lost connection may be back by the next visit.
    loading = null
    throw error
  })
  return loading
}

function insertScript(apiKey: string): Promise<GoogleMapsApi> {
  const page = window as MapsWindow
  return new Promise((resolve, reject) => {
    const script = document.createElement("script")
    const finish = (error: GoogleMapsError | null) => {
      clearTimeout(timer)
      delete page.__surveyMapsReady
      const api = page.google?.maps
      if (!error && api) {
        resolve(api)
        return
      }
      script.remove()
      reject(error ?? new GoogleMapsError("network"))
    }
    const timer = setTimeout(() => finish(new GoogleMapsError("network")), LOAD_TIMEOUT_MS)
    page.__surveyMapsReady = () => finish(null)
    page.gm_authFailure = () => {
      rejected = true
      for (const listener of rejectionListeners) listener()
    }
    const query = new URLSearchParams({
      key: apiKey,
      v: "quarterly",
      libraries: "marker",
      loading: "async",
      callback: "__surveyMapsReady",
      auth_referrer_policy: "origin",
    })
    script.src = `https://maps.googleapis.com/maps/api/js?${query}`
    script.async = true
    script.onerror = () => finish(new GoogleMapsError("network"))
    document.head.append(script)
  })
}
