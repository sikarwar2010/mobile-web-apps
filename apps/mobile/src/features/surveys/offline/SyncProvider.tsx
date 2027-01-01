import { useOnline } from "@/lib/network/NetworkProvider"
import { getApiErrorMessage, isApiClientError } from "@/services/api/client"
import {
  createCoOwner,
  createFloor,
  createSurvey,
  createSurveyRental,
  deleteCoOwner,
  deleteFloor,
  deleteSurveyRental,
  getSurveyRecord,
  patchSurvey,
  replaceSurveyPhoto,
  submitSurvey,
  updateCoOwner,
  updateFloor,
  updateSurveyRental,
  uploadSurveyPhoto,
} from "@/services/api/surveys"
import { useAppSession } from "@/features/auth/session/AppSessionProvider"
import { useAuth } from "@clerk/expo"
import { useQueryClient } from "@tanstack/react-query"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { AppState } from "react-native"
import { replaceRecordCache, updateRecordCache, useInvalidateSurveyLists } from "../hooks/queries"
import { isAutosaveAutoRetryable } from "../lib/autosave-retry"
import { clearPendingPatch, loadPendingPatch } from "../lib/pending-store"
import { hasQueuedWork, overlayEntry, type ChildOp, type OutboxEntry } from "./outbox"
import { OutboxStore } from "./outbox-store"
import { recoverCapture } from "./photo-capture"
import { syncBackoffMs, syncSurvey, type SyncApi, type SyncResult } from "./sync-survey"

const api: SyncApi = {
  createSurvey,
  getRecord: getSurveyRecord,
  patchSurvey,
  createOwner: (surveyId, body) => createCoOwner({ surveyId, ...body }),
  updateOwner: updateCoOwner,
  deleteOwner: deleteCoOwner,
  createFloor: (surveyId, body) => createFloor({ surveyId, ...body }),
  updateFloor,
  deleteFloor,
  createRental: (surveyId, body) => createSurveyRental({ surveyId, ...body }),
  updateRental: updateSurveyRental,
  deleteRental: (id, surveyId) => deleteSurveyRental(id, surveyId),
  uploadPhoto: (surveyId, photo) => uploadSurveyPhoto({ surveyId, ...photo }),
  replacePhoto: (surveyId, photoId, photo) => replaceSurveyPhoto(photoId, { surveyId, ...photo }),
  submit: submitSurvey,
  describe: (error) => ({
    retryable: isApiClientError(error) && (isAutosaveAutoRetryable(error) || error.statusCode === 429),
    statusCode: isApiClientError(error) ? error.statusCode : 0,
    retryAfterMs: isApiClientError(error) ? error.retryAfterMs : null,
    message:
      isApiClientError(error) && error.errors?.length
        ? error.errors.join("\n")
        : getApiErrorMessage(error, "Could not sync this survey."),
  }),
}

class SyncPausedError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs: number | null
  ) {
    super(message)
  }
}

type SyncValue = {
  store: OutboxStore
  entries: Readonly<Record<string, OutboxEntry>>
  /** Every survey with something the server has not confirmed. */
  pendingIds: readonly string[]
  syncingIds: ReadonlySet<string>
  lastSyncedAt: number | null
  /** Syncs one survey now. An open form passes `includeFields: false` because it saves its own fields. */
  syncOne: (surveyId: string, options?: { includeFields?: boolean }) => Promise<SyncResult>
  syncAll: (manual?: boolean) => Promise<void>
  /** Marks a survey as open in the form, so background sync leaves it alone. */
  holdForEditor: (surveyId: string) => () => void
}

const SyncContext = createContext<SyncValue | null>(null)

export function SyncProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [store] = useState(() => new OutboxStore(userId))
  const { entries, pendingFieldIds } = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const online = useOnline()
  const { userId: owner } = useAuth()
  const { state: sessionState, refresh: refreshSession } = useAppSession()
  const queryClient = useQueryClient()
  const invalidateLists = useInvalidateSurveyLists()
  // Read when a sync runs, so a refreshed profile object never restarts the queue or refetches the screen.
  const sessionStateRef = useRef(sessionState)
  useEffect(() => {
    sessionStateRef.current = sessionState
  }, [sessionState])
  const [syncingIds, setSyncingIds] = useState<ReadonlySet<string>>(new Set())
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null)
  const inFlight = useRef(new Map<string, Promise<SyncResult>>())
  const editors = useRef(new Set<string>())
  const failures = useRef(0)
  const wasOffline = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const running = useRef<Promise<void> | null>(null)
  const pendingIds = useMemo(
    () => [...new Set([...Object.keys(entries), ...pendingFieldIds])],
    [entries, pendingFieldIds]
  )

  const syncOneRef = useRef<SyncValue["syncOne"]>(() => Promise.reject(new Error("Sync is not ready")))
  const syncOne = useCallback(
    (surveyId: string, options?: { includeFields?: boolean }): Promise<SyncResult> => {
      const active = inFlight.current.get(surveyId)
      if (active) {
        // Work added after the running sync passed that step gets a run of its own.
        return active.then((result) =>
          result.status === "synced" && hasQueuedWork(store.get(result.surveyId))
            ? syncOneRef.current(result.surveyId, options)
            : result
        )
      }
      const run = (async () => {
        await store.load()
        setSyncingIds((prev) => new Set(prev).add(surveyId))
        try {
          const session = sessionStateRef.current
          if (session.status === "disabled") {
            return { status: "blocked" as const, surveyId, message: session.message }
          }
          const result = await syncSurvey(
            surveyId,
            api,
            {
              getEntry: (id) => store.get(id),
              updateEntry: (id, change) => store.update(id, change),
              adoptServerId: (localId, serverId) => store.adoptServerId(localId, serverId),
              rowSaved: async (id, op, serverId) => {
                store.serverIds.set(op.id, serverId)
                if (!owner) return
                const saved = { ...op, id: serverId, action: op.action === "create" ? "update" : op.action } as ChildOp
                updateRecordCache(queryClient, owner, id, (record) =>
                  overlayEntry(record, { ...store.get(id), children: [saved] })
                )
                // Query updates reach React on the next task. The queued copy stays visible until then.
                await new Promise((resolve) => setTimeout(resolve, 32))
              },
              loadPatch: (id) => loadPendingPatch(userId, id),
              clearPatch: (id) => clearPendingPatch(userId, id),
              discardPhotoFile: (photo) => store.discardPhoto(photo),
            },
            { includeFields: options?.includeFields ?? true }
          )
          if (result.status === "synced" && result.record) {
            if (owner) replaceRecordCache(queryClient, owner, result.record)
            setLastSyncedAt(Date.now())
            invalidateLists()
          }
          if (result.status === "blocked" && /disabled/i.test(result.message)) {
            void refreshSession()
          }
          return result
        } finally {
          await store.refreshPendingFields()
          setSyncingIds((prev) => {
            const next = new Set(prev)
            next.delete(surveyId)
            return next
          })
          inFlight.current.delete(surveyId)
        }
      })()
      inFlight.current.set(surveyId, run)
      return run
    },
    [store, userId, owner, queryClient, invalidateLists, refreshSession]
  )

  useEffect(() => {
    syncOneRef.current = syncOne
  }, [syncOne])

  const syncAll = useCallback(
    (manual = false): Promise<void> => {
      if (running.current) return running.current
      const run = (async () => {
        await refreshSession("resume")
        if (sessionStateRef.current.status === "disabled") {
          return
        }
        await store.load()
        await store.refreshPendingFields()
        const snapshot = store.getSnapshot()
        const ids = [...new Set([...Object.keys(snapshot.entries), ...snapshot.pendingFieldIds])]
        for (const id of ids) {
          if (editors.current.has(id)) continue
          // Refused work needs the surveyor. Only an explicit "Sync now" sends it again.
          const entry = store.get(id)
          if (entry.issue && !(manual && (hasQueuedWork(entry) || snapshot.pendingFieldIds.includes(id)))) continue
          const result = await syncOne(id)
          if (result.status === "retry") throw new SyncPausedError(result.message, result.retryAfterMs ?? null)
        }
      })()
      running.current = run
      const done = () => {
        running.current = null
      }
      run.then(done, done)
      return run
    },
    [store, syncOne, refreshSession]
  )

  const schedule = useCallback(
    (delayMs: number) => {
      const arm = (ms: number) => {
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => {
          syncAll().then(
            () => {
              failures.current = 0
            },
            (error: unknown) => {
              failures.current += 1
              arm(syncBackoffMs(failures.current, error instanceof SyncPausedError ? error.retryAfterMs : null))
            }
          )
        }, ms)
      }
      arm(delayMs)
    },
    [syncAll]
  )

  useEffect(() => {
    void store
      .load()
      .then(() => recoverCapture(store))
      .catch(() => undefined)
  }, [store])

  // Regaining a connection, or returning to the app, starts the queue again and refreshes what is on screen.
  useEffect(() => {
    if (!online) {
      wasOffline.current = true
      if (timer.current) clearTimeout(timer.current)
      return
    }
    failures.current = 0
    schedule(1_000)
    // Stored copies were shown while offline, so only a real return to the network refetches what is on screen.
    if (wasOffline.current) void queryClient.invalidateQueries({ refetchType: "active" })
    wasOffline.current = false
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        failures.current = 0
        schedule(0)
      }
    })
    return () => {
      subscription.remove()
      if (timer.current) clearTimeout(timer.current)
    }
  }, [online, queryClient, schedule])

  const holdForEditor = useCallback(
    (surveyId: string) => {
      editors.current.add(surveyId)
      return () => {
        editors.current.delete(surveyId)
        schedule(1_500)
      }
    },
    [schedule]
  )

  const value = useMemo<SyncValue>(
    () => ({ store, entries, pendingIds, syncingIds, lastSyncedAt, syncOne, syncAll, holdForEditor }),
    [store, entries, pendingIds, syncingIds, lastSyncedAt, syncOne, syncAll, holdForEditor]
  )
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>
}

export function useSync(): SyncValue {
  const value = useContext(SyncContext)
  if (!value) throw new Error("useSync must be used within SyncProvider")
  return value
}
