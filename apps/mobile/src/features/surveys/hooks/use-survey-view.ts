import { useMemo } from "react"
import { overlayEntry } from "../offline/outbox"
import { useSync } from "../offline/SyncProvider"
import type { SurveyRecord } from "../types"
import { useSurveyRecord } from "./queries"

/** The survey as this device knows it: the server record, or the device-only record, plus queued changes. */
export function useSurveyView(surveyId: string) {
  const { entries, store } = useSync()
  const entry = entries[surveyId]
  const query = useSurveyRecord(surveyId)
  const base = entry?.local?.record ?? query.data
  const record = useMemo<SurveyRecord | undefined>(
    () => (base ? overlayEntry(base, entry, store.serverIds) : undefined),
    [base, entry, store]
  )
  return { record, entry, query, isLocal: Boolean(entry?.local) }
}
