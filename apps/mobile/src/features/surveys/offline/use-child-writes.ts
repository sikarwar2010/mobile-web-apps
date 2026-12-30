import { useOnline } from "@/lib/network/NetworkProvider"
import { isApiClientError } from "@/services/api/client"
import {
  createCoOwner,
  createFloor,
  createSurveyRental,
  deleteCoOwner,
  deleteFloor,
  deleteSurveyRental,
  updateCoOwner,
  updateFloor,
  updateSurveyRental,
} from "@/services/api/surveys"
import { randomUUID } from "expo-crypto"
import { useCallback } from "react"
import { useRecordCache } from "../hooks/queries"
import { isAutosaveAutoRetryable } from "../lib/autosave-retry"
import { enqueueChild, isLocalId, LOCAL_ID_PREFIX, overlayEntry, type ChildOp } from "./outbox"
import { useSync } from "./SyncProvider"

export function newRowId(): string {
  return `${LOCAL_ID_PREFIX}${randomUUID()}`
}

async function send(surveyId: string, op: ChildOp): Promise<string> {
  if (op.action === "create") {
    const row =
      op.kind === "owner"
        ? await createCoOwner({ surveyId, ...op.body })
        : op.kind === "rental"
          ? await createSurveyRental({ surveyId, ...op.body })
          : await createFloor({ surveyId, ...op.body })
    return row.id
  }
  if (op.action === "update") {
    await (op.kind === "owner"
      ? updateCoOwner(op.id, op.body)
      : op.kind === "rental"
        ? updateSurveyRental(op.id, op.body)
        : updateFloor(op.id, op.body))
  } else {
    await (op.kind === "owner"
      ? deleteCoOwner(op.id)
      : op.kind === "rental"
        ? deleteSurveyRental(op.id)
        : deleteFloor(op.id))
  }
  return op.id
}

/**
 * Saves an owner or floor. The server is tried first. When it cannot be reached the change is stored on the
 * device and sent later. A change the server refuses is thrown, so the form can show why.
 */
export function useChildWrites(surveyId: string): (op: ChildOp) => Promise<void> {
  const { store, syncOne } = useSync()
  const online = useOnline()
  const cache = useRecordCache()
  return useCallback(
    async (input: ChildOp) => {
      const op: ChildOp = { ...input, id: store.serverIds.get(input.id) ?? input.id }
      const id = store.serverSurveyId(surveyId)
      const queue = () => store.update(id, (entry) => ({ ...entry, children: enqueueChild(entry.children, op) }))
      const mustQueue =
        !online || isLocalId(id) || store.get(id).children.length > 0 || (op.action !== "create" && isLocalId(op.id))
      if (mustQueue) {
        await queue()
        if (online && !isLocalId(id)) void syncOne(id, { includeFields: false }).catch(() => undefined)
        return
      }
      try {
        const serverId = await send(id, op)
        const saved = { ...op, id: serverId, action: op.action === "create" ? "update" : op.action } as ChildOp
        cache.update(id, (record) => overlayEntry(record, { ...store.get(id), children: [saved] }))
      } catch (error) {
        if (!isApiClientError(error) || !isAutosaveAutoRetryable(error) || error.statusCode === 409) throw error
        await queue()
      }
    },
    [store, surveyId, online, cache, syncOne]
  )
}
