/** Device, Clerk and server fakes used by app-hooks.mjs. Tests drive them through `device`, `clerk` and `server`. */
import { createElement, useSyncExternalStore } from "react"
import { randomUUID as nodeUuid } from "node:crypto"

function store(initial) {
  let value = initial
  const listeners = new Set()
  return {
    get: () => value,
    set(next) {
      value = next
      for (const listener of listeners) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

const jwt = (sub) => `h.${Buffer.from(JSON.stringify({ sub })).toString("base64")}.s`

const clerkStore = store({ isLoaded: true, isSignedIn: false, userId: null, sessionId: null, user: null })
export const clerk = {
  tokenRequests: 0,
  signIn(userId, sessionId = `sess_${userId}`) {
    clerkStore.set({ isLoaded: true, isSignedIn: true, userId, sessionId, user: { id: userId, fullName: userId } })
  },
  signOut() {
    clerkStore.set({ isLoaded: true, isSignedIn: false, userId: null, sessionId: null, user: null })
  },
  /** Clerk hands out a new object for the same person on every resource update, such as a token refresh. */
  touchUser(change = {}) {
    const current = clerkStore.get()
    clerkStore.set({ ...current, user: { ...current.user, ...change } })
  },
}
const useClerkState = () => useSyncExternalStore(clerkStore.subscribe, clerkStore.get)
async function getToken() {
  clerk.tokenRequests += 1
  const { userId } = clerkStore.get()
  return userId ? jwt(userId) : null
}
async function clerkSignOut() {
  clerk.signOut()
}
export function useAuth() {
  const { isLoaded, isSignedIn, userId, sessionId } = useClerkState()
  return { isLoaded, isSignedIn, userId, sessionId, getToken, signOut: clerkSignOut }
}
export function useUser() {
  return { user: useClerkState().user }
}

const appStateListeners = new Set()
const networkListeners = new Set()
export const AppState = {
  currentState: "active",
  addEventListener(_type, listener) {
    appStateListeners.add(listener)
    return { remove: () => appStateListeners.delete(listener) }
  },
}
let network = { isConnected: true, isInternetReachable: true }
export const getNetworkStateAsync = async () => network
export function addNetworkStateListener(listener) {
  networkListeners.add(listener)
  return { remove: () => networkListeners.delete(listener) }
}
export const device = {
  setAppState(state) {
    AppState.currentState = state
    for (const listener of [...appStateListeners]) listener(state)
  },
  setOnline(online) {
    network = { isConnected: online, isInternetReachable: online }
    for (const listener of [...networkListeners]) listener(network)
  },
}

export const storage = new Map()
export const AsyncStorage = {
  getItem: async (key) => storage.get(key) ?? null,
  setItem: async (key, value) => void storage.set(key, value),
  multiSet: async (rows) => rows.forEach(([key, value]) => storage.set(key, value)),
  removeItem: async (key) => void storage.delete(key),
  getAllKeys: async () => [...storage.keys()],
  multiGet: async (keys) => keys.map((key) => [key, storage.get(key) ?? null]),
  multiRemove: async (keys) => keys.forEach((key) => storage.delete(key)),
}

/** Counts requests and enforces the API's real limit: 120 per user, per route handler, per 60 seconds. */
export const server = {
  requests: [],
  handler: () => ({ data: {} }),
  latencyMs: 5,
  count: (pattern) => server.requests.filter((request) => pattern.test(`${request.method} ${request.path}`)).length,
  reset() {
    server.requests = []
  },
}
export async function fakeFetch(url, init = {}) {
  const request = { method: init.method ?? "GET", path: url.replace("https://api.test", ""), headers: init.headers }
  server.requests.push(request)
  await new Promise((resolve, reject) => {
    const abort = () => reject(Object.assign(new Error("Aborted"), { name: "AbortError" }))
    if (init.signal?.aborted) return abort()
    setTimeout(resolve, server.latencyMs)
    init.signal?.addEventListener("abort", () => {
      request.aborted = true
      abort()
    })
  })
  const { status = 200, message = "ok", data = null, headers } = await server.handler(request)
  return new Response(JSON.stringify({ success: status < 400, message, data, errors: null }), { status, headers })
}

export const getApiBaseUrl = () => "https://api.test"
export class ApiUrlConfigurationError extends Error {}
export const randomUUID = () => nodeUuid()
/** File contents by URI. */
export const files = new Map()
export class File {
  constructor(...parts) {
    this.uri = parts.map((part) => part.uri ?? part).join("/")
  }
  get exists() {
    return files.has(this.uri)
  }
  async copy(target) {
    if (!this.exists) throw new Error(`No file ${this.uri}`)
    files.set(target.uri, files.get(this.uri))
  }
  delete() {
    files.delete(this.uri)
  }
}
export class Directory extends File {
  create() {
    files.set(this.uri, "folder")
  }
}
export const Paths = { document: "document" }
export const SaveFormat = { JPEG: "jpeg" }
export const ImageManipulator = {
  manipulate: (uri) => ({
    resize: () => undefined,
    renderAsync: async () => ({
      saveAsync: async () => {
        files.set("cache/small.jpg", files.get(uri))
        return { uri: "cache/small.jpg", width: 1600, height: 1200 }
      },
    }),
  }),
}
export const camera = { pending: null }
export async function getPendingResultAsync() {
  const result = camera.pending
  camera.pending = null
  return result
}
export const imageCache = { cleared: 0 }
export const Image = {
  clearMemoryCache: async () => true,
  clearDiskCache: async () => {
    imageCache.cleared += 1
    return true
  },
}
export const Constants = {}
export const getItemAsync = async () => null
export const setItemAsync = async () => undefined
export const deleteItemAsync = async () => undefined
export const StyleSheet = { create: (styles) => styles }
export const Platform = { OS: "android", select: (options) => options.android }
export const colors = {}
export const View = ({ children }) => children ?? null
export const Screen = View
/** What the router and the full-screen messages were last asked to show. */
export const navigation = {
  params: {},
  reset() {
    Object.assign(navigation, { params: {}, redirect: null, backs: 0, status: null })
  },
}
navigation.reset()
export const StatusView = (props) => {
  navigation.status = props
  return null
}
export const Redirect = ({ href }) => {
  navigation.redirect = href
  return null
}
const router = {
  canGoBack: () => true,
  back: () => void (navigation.backs += 1),
  replace: (href) => void (navigation.redirect = href),
}
export const useRouter = () => router
export const useLocalSearchParams = () => navigation.params

/** Clerk's sign-in and sign-up attempts during a Google round trip. */
export const sso = {
  reset() {
    Object.assign(sso, {
      reloads: [],
      transfers: 0,
      onReload: () => undefined,
      signIn: {
        id: "sia_1",
        status: "needs_identifier",
        createdSessionId: null,
        firstFactorVerification: { status: "unverified" },
        reload: async ({ rotatingTokenNonce }) => {
          sso.reloads.push(rotatingTokenNonce)
          sso.onReload(sso.signIn)
        },
      },
      signUp: {
        status: null,
        createdSessionId: null,
        create: async () => {
          sso.transfers += 1
          Object.assign(sso.signUp, { status: "complete", createdSessionId: "sess_new" })
        },
      },
    })
  },
}
sso.reset()
const setActive = async ({ session }) => clerk.signIn("user_google", session)
export const useSignIn = () => ({ isLoaded: true, signIn: sso.signIn, setActive })
export const useSignUp = () => ({ isLoaded: true, signUp: sso.signUp, setActive })
export const isClerkAPIResponseError = () => false

export const screens = { Current: () => null }
/** Stands for the signed-in navigation tree: whatever screen the test put in `screens.Current`. */
export function Stack() {
  const Current = screens.Current
  return createElement(Current)
}

// JSON requests use the global fetch, uploads use expo/fetch. Both reach the same fake server.
globalThis.fetch = fakeFetch
