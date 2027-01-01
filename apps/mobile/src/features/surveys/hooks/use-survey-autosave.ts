import type { SurveyEditableFields, SurveyPatch, SurveyRecord } from "@/features/surveys/types"
import { getApiErrorMessage, isApiClientError } from "@/services/api/client"
import { getSurveyRecord, patchSurvey } from "@/services/api/surveys"
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react"
import { AppState } from "react-native"
import { isAutosaveAutoRetryable, nextAutosaveRetryDelayMs } from "../lib/autosave-retry"
import { applyPatch, isEmptyPatch, mergePatch, recordToFields, subtractSentPatch } from "../lib/patch"
import { clearPendingPatch, loadPendingPatch, savePendingPatch } from "../lib/pending-store"
import { conflictingFields, forgetKeys, rememberBase, rememberSent, type PatchBase } from "../offline/conflicts"
import { isLocalId } from "../offline/outbox"
import { syncReducer, type SyncStatus } from "../lib/sync-state"
import { useRecordCache } from "./queries"

const SAVE_DEBOUNCE_MS = 800
const PERSIST_DEBOUNCE_MS = 250
const STORAGE_FULL = "This phone could not store your changes. Free up space, and stay on this screen until they sync."
const LOCAL_ONLY = "Saved on this device. It will sync when you are back online."
const CONFLICT = "Someone else changed the same details on the server. Choose which values to keep."

export type FlushResult = { ok: true } | { ok: false; reason: "offline" | "rejected"; message: string }

type SaveOutcome = FlushResult

type Options = {
  userId: string
  record: SurveyRecord | undefined
  /** False when the survey is not editable (submitted, approved, rejected-not-reopened). */
  enabled: boolean
}

export type FieldConflict = { server: SurveyRecord; keys: (keyof SurveyPatch)[] }

export type SurveyAutosave = {
  fields: SurveyEditableFields | null
  status: SyncStatus
  setFields: (patch: SurveyPatch, options?: { immediate?: boolean }) => void
  /** Sends everything pending now. `ok` only when the server confirmed all local edits. */
  flush: () => Promise<FlushResult>
  retry: () => void
  hasPending: boolean
  /** Set when another person changed the same fields on the server. Nothing is sent until it is resolved. */
  conflict: FieldConflict | null
  resolveConflict: (keep: "mine" | "server") => void
  /** Carries unsent edits to the server id once a survey created on this device has been registered. */
  moveTo: (serverId: string) => Promise<void>
}

export function useSurveyAutosave({ userId, record, enabled }: Options): SurveyAutosave {
  const recordCache = useRecordCache()
  const surveyId = record?.id ?? null
  const [status, dispatch] = useReducer(syncReducer, { kind: "idle" })
  const [pending, setPending] = useState<SurveyPatch>({})
  const [conflict, setConflict] = useState<FieldConflict | null>(null)
  const pendingRef = useRef<SurveyPatch>({})
  const baseRef = useRef<PatchBase>({})
  const fieldsRef = useRef<SurveyEditableFields | null>(null)
  /** Edits that waited (restored from storage, or after a failed send) are compared with the server first. */
  const checkServerRef = useRef(false)
  const movedRef = useRef(false)
  const inFlightRef = useRef<Promise<SaveOutcome> | null>(null)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryAttemptRef = useRef(0)
  const retryAfterRef = useRef(0)
  const mountedRef = useRef(true)

  const updatePending = useCallback((next: SurveyPatch) => {
    pendingRef.current = next
    if (mountedRef.current) setPending(next)
  }, [])

  const persistSoon = useCallback(() => {
    if (!surveyId || movedRef.current) return
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current)
    persistTimerRef.current = setTimeout(() => {
      if (movedRef.current) return
      void savePendingPatch(userId, surveyId, pendingRef.current, baseRef.current).then((stored) => {
        if (!stored && mountedRef.current) dispatch({ type: "saveError", message: STORAGE_FULL, network: false })
      })
    }, PERSIST_DEBOUNCE_MS)
  }, [userId, surveyId])

  const saveOnce = useCallback(async (): Promise<SaveOutcome> => {
    if (!surveyId || !enabled) {
      if (isEmptyPatch(pendingRef.current)) return { ok: true }
      return { ok: false, reason: "rejected", message: "This survey cannot be edited." }
    }
    const sent = pendingRef.current
    if (isEmptyPatch(sent)) return { ok: true }

    if (isLocalId(surveyId)) {
      const stored = await savePendingPatch(userId, surveyId, sent, {})
      dispatch({ type: "saveError", message: stored ? LOCAL_ONLY : STORAGE_FULL, network: stored })
      return { ok: false, reason: stored ? "offline" : "rejected", message: stored ? LOCAL_ONLY : STORAGE_FULL }
    }

    dispatch({ type: "saveStart" })
    try {
      if (checkServerRef.current) {
        const server = await getSurveyRecord(surveyId)
        const keys = conflictingFields(server, pendingRef.current, baseRef.current)
        if (keys.length > 0) {
          if (mountedRef.current) setConflict({ server, keys })
          dispatch({ type: "saveError", message: CONFLICT, network: false })
          return { ok: false, reason: "rejected", message: CONFLICT }
        }
        checkServerRef.current = false
      }
      baseRef.current = rememberSent(baseRef.current, sent)
      const saved = await patchSurvey(surveyId, sent)
      retryAttemptRef.current = 0
      const remaining = subtractSentPatch(pendingRef.current, sent)
      updatePending(remaining)
      baseRef.current = forgetKeys(baseRef.current, remaining)
      recordCache.write(saved)
      if (isEmptyPatch(remaining)) {
        await clearPendingPatch(userId, surveyId)
      } else {
        await savePendingPatch(userId, surveyId, remaining, baseRef.current)
      }
      dispatch({ type: "saveSuccess", at: Date.now(), hasMoreChanges: !isEmptyPatch(remaining) })
      return { ok: true }
    } catch (error) {
      checkServerRef.current = true
      await savePendingPatch(userId, surveyId, pendingRef.current, baseRef.current)
      const network = isApiClientError(error)
        ? isAutosaveAutoRetryable(error)
        : false
      retryAfterRef.current = isApiClientError(error) ? (error.retryAfterMs ?? 0) : 0
      const message = getApiErrorMessage(error, "Could not save")
      dispatch({ type: "saveError", message, network })
      return network ? { ok: false, reason: "offline", message } : { ok: false, reason: "rejected", message }
    }
  }, [surveyId, enabled, userId, recordCache, updatePending])

  const runSave = useCallback((): Promise<SaveOutcome> => {
    // Serialize: edits made during an in-flight request are sent right after it, never in parallel.
    const previous: Promise<SaveOutcome> = inFlightRef.current ?? Promise.resolve({ ok: true })
    const task = previous.then(async () => {
      let outcome = await saveOnce()
      while (outcome.ok && !isEmptyPatch(pendingRef.current)) {
        outcome = await saveOnce()
      }
      return outcome
    })
    inFlightRef.current = task
    const clear = () => {
      if (inFlightRef.current === task) inFlightRef.current = null
    }
    task.then(clear, clear)
    return task
  }, [saveOnce])

  const scheduleSave = useCallback(
    (delayMs: number) => {
      function arm(ms: number) {
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
        saveTimerRef.current = setTimeout(() => {
          saveTimerRef.current = null
          void runSave().then((outcome) => {
            // Only network failures auto-retry; a 4xx is a server decision that waits for the user's Retry.
            if (outcome.ok || outcome.reason !== "offline" || !mountedRef.current || isEmptyPatch(pendingRef.current)) {
              return
            }
            const delay = nextAutosaveRetryDelayMs(retryAttemptRef.current)
            if (delay === null) return
            retryAttemptRef.current += 1
            arm(Math.max(delay, retryAfterRef.current))
          })
        }, ms)
      }
      arm(delayMs)
    },
    [runSave]
  )

  // Restore unsent edits from device storage (app was killed or offline last time).
  useEffect(() => {
    if (!surveyId) return
    let cancelled = false
    void loadPendingPatch(userId, surveyId).then((stored) => {
      if (cancelled || isEmptyPatch(stored.patch)) return
      baseRef.current = { ...baseRef.current, ...stored.base }
      checkServerRef.current = true
      updatePending(mergePatch(stored.patch, pendingRef.current))
      dispatch({ type: "edit" })
      if (enabled) scheduleSave(0)
    })
    return () => {
      cancelled = true
    }
  }, [userId, surveyId, enabled, scheduleSave, updatePending])

  useEffect(() => {
    mountedRef.current = true
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "background" || next === "inactive") {
        if (surveyId && !movedRef.current) {
          void savePendingPatch(userId, surveyId, pendingRef.current, baseRef.current)
        }
        if (!isEmptyPatch(pendingRef.current)) void runSave()
      } else if (next === "active" && enabled && !isEmptyPatch(pendingRef.current)) {
        // Automatic retries stop after the last delay; coming back to the app starts them again.
        retryAttemptRef.current = 0
        scheduleSave(0)
      }
    })
    return () => {
      mountedRef.current = false
      sub.remove()
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current)
      if (surveyId && !movedRef.current && !isEmptyPatch(pendingRef.current)) {
        void savePendingPatch(userId, surveyId, pendingRef.current, baseRef.current)
        void runSave()
      }
    }
  }, [userId, surveyId, enabled, runSave, scheduleSave])

  const setFields = useCallback(
    (patch: SurveyPatch, options?: { immediate?: boolean }) => {
      retryAttemptRef.current = 0
      if (fieldsRef.current) baseRef.current = rememberBase(baseRef.current, fieldsRef.current, patch)
      updatePending(mergePatch(pendingRef.current, patch))
      dispatch({ type: "edit" })
      persistSoon()
      if (enabled) scheduleSave(options?.immediate ? 0 : SAVE_DEBOUNCE_MS)
    },
    [enabled, persistSoon, scheduleSave, updatePending]
  )

  const flush = useCallback(async (): Promise<FlushResult> => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    if (isEmptyPatch(pendingRef.current) && !inFlightRef.current) return { ok: true }
    const outcome = await runSave()
    if (outcome.ok && isEmptyPatch(pendingRef.current)) return { ok: true }
    if (!outcome.ok) return outcome
    return { ok: false, reason: "rejected", message: "Could not save" }
  }, [runSave])

  const retry = useCallback(() => {
    retryAttemptRef.current = 0
    scheduleSave(0)
  }, [scheduleSave])

  const baseFields = useMemo(() => (record ? recordToFields(record) : null), [record])
  const fields = useMemo(() => (baseFields ? applyPatch(baseFields, pending) : null), [baseFields, pending])

  useEffect(() => {
    fieldsRef.current = fields
  }, [fields])

  const resolveConflict = useCallback(
    (keep: "mine" | "server") => {
      if (!conflict || !surveyId) return
      const next: SurveyPatch = { ...pendingRef.current }
      const base: PatchBase = { ...baseRef.current }
      for (const key of conflict.keys) {
        if (keep === "server") delete next[key]
        // The server value has now been seen and knowingly replaced.
        else base[key as keyof PatchBase] = undefined
      }
      if (keep === "server" && isEmptyPatch(next))
        dispatch({ type: "saveSuccess", at: Date.now(), hasMoreChanges: false })
      baseRef.current = base
      updatePending(next)
      recordCache.write(conflict.server)
      setConflict(null)
      void savePendingPatch(userId, surveyId, next, base)
      scheduleSave(0)
    },
    [conflict, surveyId, userId, recordCache, updatePending, scheduleSave]
  )

  const moveTo = useCallback(
    async (serverId: string) => {
      movedRef.current = true
      await savePendingPatch(userId, serverId, pendingRef.current, {})
      if (surveyId) await clearPendingPatch(userId, surveyId)
    },
    [surveyId, userId]
  )

  return {
    fields,
    status,
    setFields,
    flush,
    retry,
    hasPending: !isEmptyPatch(pending),
    conflict,
    resolveConflict,
    moveTo,
  }
}
