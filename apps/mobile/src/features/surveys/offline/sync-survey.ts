import { isAlreadySubmittedError, isFieldEditable } from "../lib/lifecycle.ts"
import { isEmptyPatch } from "../lib/patch.ts"
import type { SurveyCoOwner, SurveyFloor, SurveyPatch, SurveyPhoto, SurveyRecord, SurveyRental } from "../types.ts"
import { conflictingFields, type PatchBase } from "./conflicts.ts"
import {
  completeChild,
  findExistingChild,
  photoSendMode,
  type ChildOp,
  type CreateSurveyBody,
  type FloorBody,
  type OutboxEntry,
  type OwnerBody,
  type QueuedPhoto,
  type RentalBody,
} from "./outbox.ts"

/** What went wrong, reduced to the only question that matters here: may this be repeated without the user? */
export type FailureInfo = { retryable: boolean; statusCode: number; message: string; retryAfterMs?: number | null }

export type SyncApi = {
  createSurvey: (body: CreateSurveyBody) => Promise<{ id: string }>
  getRecord: (id: string) => Promise<SurveyRecord>
  patchSurvey: (id: string, patch: SurveyPatch) => Promise<unknown>
  createOwner: (surveyId: string, body: OwnerBody) => Promise<SurveyCoOwner>
  updateOwner: (id: string, body: OwnerBody) => Promise<unknown>
  deleteOwner: (id: string) => Promise<unknown>
  createFloor: (surveyId: string, body: FloorBody) => Promise<SurveyFloor>
  updateFloor: (id: string, body: FloorBody) => Promise<unknown>
  deleteFloor: (id: string) => Promise<unknown>
  createRental: (surveyId: string, body: RentalBody) => Promise<SurveyRental>
  updateRental: (id: string, body: RentalBody) => Promise<unknown>
  deleteRental: (id: string, surveyId?: string) => Promise<unknown>
  uploadPhoto: (surveyId: string, photo: QueuedPhoto) => Promise<SurveyPhoto>
  replacePhoto: (surveyId: string, photoId: string, photo: QueuedPhoto) => Promise<SurveyPhoto>
  submit: (id: string) => Promise<unknown>
  describe: (error: unknown) => FailureInfo
}

export type SyncStorage = {
  /** The live queue. The surveyor can keep adding to it while a sync is running, so it is re-read at every step. */
  getEntry: (surveyId: string) => OutboxEntry
  /** Every confirmed step is stored before the next one starts, so a killed app resumes instead of repeating. */
  updateEntry: (surveyId: string, change: (entry: OutboxEntry) => OutboxEntry) => Promise<void>
  /** Moves a device-only survey, with its typed fields, to its server id. */
  adoptServerId: (localId: string, serverId: string) => Promise<void>
  /** Called before a confirmed change leaves the queue, so the screen never loses the row in between. */
  rowSaved: (surveyId: string, op: ChildOp, serverId: string) => Promise<void>
  loadPatch: (surveyId: string) => Promise<{ patch: SurveyPatch; base: PatchBase }>
  clearPatch: (surveyId: string) => Promise<void>
  discardPhotoFile: (photo: QueuedPhoto) => void
}

export type SyncResult =
  | { status: "synced"; surveyId: string; record: SurveyRecord | null; submitted: boolean }
  | { status: "retry"; surveyId: string; message: string; retryAfterMs?: number | null }
  | { status: "blocked"; surveyId: string; message: string }

export const CONFLICT_MESSAGE =
  "This survey was changed on the server while you were offline. Open it to choose which values to keep."
export const LOCKED_MESSAGE =
  "This survey can no longer be edited on the server. Your unsent changes are kept on this device."

/**
 * Sends one survey's queued work in a fixed order: create, fields, owners and floors, photos, submission.
 * Submission is last and only runs when everything before it was confirmed. A queued submission always takes the
 * fields with it, even when `includeFields` is false because an open form normally sends its own.
 */
export async function syncSurvey(
  startId: string,
  api: SyncApi,
  storage: SyncStorage,
  options: { includeFields: boolean }
): Promise<SyncResult> {
  let surveyId = startId
  const entry = () => storage.getEntry(surveyId)
  const update = (change: (current: OutboxEntry) => OutboxEntry) => storage.updateEntry(surveyId, change)
  const block = async (kind: "failed" | "conflict", message: string): Promise<SyncResult> => {
    // A queued submission locks the form. Refused work needs the surveyor, so the lock is lifted and they submit again.
    await update((current) => ({ ...current, submitQueuedAt: null, issue: { kind, message } }))
    return { status: "blocked", surveyId, message }
  }

  try {
    if (entry().issue) await update((current) => ({ ...current, issue: null }))
    const local = entry().local
    if (local) {
      let created: { id: string }
      try {
        created = await api.createSurvey(local.create)
      } catch (error) {
        // The temporary property ID is unique, so 409 means an earlier attempt already created this survey.
        if (api.describe(error).statusCode !== 409) throw error
        created = await api.getRecord(local.create.propertyId)
      }
      await storage.adoptServerId(surveyId, created.id)
      surveyId = created.id
    }

    // A submission must never leave unsent field changes behind, whoever started this sync.
    const sendFields = options.includeFields || entry().submitQueuedAt !== null
    const stored = sendFields ? await storage.loadPatch(surveyId) : null
    const hasFields = stored !== null && !isEmptyPatch(stored.patch)
    const hasRows = entry().children.length > 0 || entry().photos.length > 0
    if (!hasFields && !hasRows && !entry().submitQueuedAt) {
      return { status: "synced", surveyId, record: null, submitted: false }
    }

    let record = await api.getRecord(surveyId)
    if (!isFieldEditable(record.surveyStatus)) {
      if (!hasFields && !hasRows && (record.surveyStatus === "SUBMITTED" || record.surveyStatus === "APPROVED")) {
        await update((current) => ({ ...current, submitQueuedAt: null }))
        return { status: "synced", surveyId, record, submitted: true }
      }
      return await block("conflict", LOCKED_MESSAGE)
    }

    if (stored && hasFields) {
      if (conflictingFields(record, stored.patch, stored.base).length > 0) {
        return await block("conflict", CONFLICT_MESSAGE)
      }
      await api.patchSurvey(surveyId, stored.patch)
      await storage.clearPatch(surveyId)
    }

    while (entry().children.length > 0 || entry().photos.length > 0) {
      const op = entry().children[0]
      if (op) {
        const serverId = await sendChild(op, surveyId, record, api)
        await storage.rowSaved(surveyId, op, serverId)
        await update((current) => ({ ...current, children: completeChild(current.children, op, serverId) }))
        continue
      }
      const photo = entry().photos[0]!
      const send = photoSendMode(record, photo)
      if (send.mode !== "skip") {
        const row =
          send.mode === "create"
            ? await api.uploadPhoto(surveyId, photo)
            : await api.replacePhoto(surveyId, send.photoId, photo)
        if (!row.objectKey) return await block("failed", "Photo storage did not confirm the upload. Try again.")
        record = { ...record, photos: [...record.photos.filter((item) => item.id !== row.id), row] }
      }
      await update((current) => ({ ...current, photos: current.photos.filter((item) => item.id !== photo.id) }))
      storage.discardPhotoFile(photo)
    }

    let submitted = false
    if (entry().submitQueuedAt) {
      try {
        await api.submit(surveyId)
      } catch (error) {
        const failure = api.describe(error)
        if (!isAlreadySubmittedError(failure.message)) {
          // The server refused the content: the surveyor has to fix it and submit again.
          if (!failure.retryable && failure.statusCode !== 401) {
            await update((current) => ({ ...current, submitQueuedAt: null }))
          }
          throw error
        }
      }
      submitted = true
      await update((current) => ({ ...current, submitQueuedAt: null }))
    }
    return { status: "synced", surveyId, record: await api.getRecord(surveyId), submitted }
  } catch (error) {
    const failure = api.describe(error)
    if (failure.statusCode === 401 && /disabled/i.test(failure.message)) {
      return block("failed", failure.message)
    }
    if (failure.retryable || failure.statusCode === 401) {
      return {
        status: "retry",
        surveyId,
        message: failure.message,
        ...(failure.retryAfterMs ? { retryAfterMs: failure.retryAfterMs } : {}),
      }
    }
    return block("failed", failure.message)
  }
}

/** Sends one owner or floor change and returns the id the server knows the row by. */
async function sendChild(op: ChildOp, surveyId: string, record: SurveyRecord, api: SyncApi): Promise<string> {
  if (op.action === "create") {
    const existing = findExistingChild(record, op)
    if (existing) return existing
    const row =
      op.kind === "owner"
        ? await api.createOwner(surveyId, op.body)
        : op.kind === "rental"
          ? await api.createRental(surveyId, op.body)
          : await api.createFloor(surveyId, op.body)
    return row.id
  }
  if (op.action === "update") {
    await (op.kind === "owner"
      ? api.updateOwner(op.id, op.body)
      : op.kind === "rental"
        ? api.updateRental(op.id, op.body)
        : api.updateFloor(op.id, op.body))
    return op.id
  }
  try {
    await (op.kind === "owner"
      ? api.deleteOwner(op.id)
      : op.kind === "rental"
        ? api.deleteRental(op.id, surveyId)
        : api.deleteFloor(op.id))
  } catch (error) {
    if (api.describe(error).statusCode !== 404) throw error
  }
  return op.id
}

const BACKOFF_MS = [5_000, 15_000, 45_000, 120_000, 300_000] as const

/** Never sooner than the server asked. Jitter spreads out phones that lost the same network together. */
export function syncBackoffMs(
  failures: number,
  retryAfterMs: number | null = null,
  random: () => number = Math.random
): number {
  const step = BACKOFF_MS[Math.min(Math.max(failures, 1), BACKOFF_MS.length) - 1]!
  return Math.max(step, retryAfterMs ?? 0) + Math.round(random() * step * 0.2)
}
