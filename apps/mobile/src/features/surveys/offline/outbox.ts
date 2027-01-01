import type { SurveyCoOwner, SurveyFloor, SurveyPhoto, SurveyRecord, SurveyRental } from "../types.ts"

/**
 * Work that has not reached the server yet, per survey. Pure functions only: storage, network and React
 * live in the neighbouring files so every rule here is unit-tested.
 */
export type OwnerBody = {
  name: string
  fatherOrHusbandName: string | null
  mobile: string | null
  alternateMobile: string | null
}

export type FloorBody = {
  floorPosition: SurveyFloor["floorPosition"]
  usageFactor: SurveyFloor["usageFactor"]
  usageType: NonNullable<SurveyFloor["usageType"]>
  constructionType: SurveyFloor["constructionType"]
  areaSqFt: number
}

export type RentalBody = {
  tenantName: string
  monthlyRent: string | null
  rentedPortion: string | null
  floorId: string | null
  tenantMobile: string | null
  tenancyStartDate: string | null
  remarks: string | null
}

export type ChildOp =
  | { kind: "owner"; action: "create" | "update"; id: string; body: OwnerBody }
  | { kind: "floor"; action: "create" | "update"; id: string; body: FloorBody }
  | { kind: "rental"; action: "create" | "update"; id: string; body: RentalBody }
  | { kind: "owner" | "floor" | "rental"; action: "delete"; id: string }

export type QueuedPhoto = {
  id: string
  photoType: SurveyPhoto["photoType"]
  uri: string
  width: number
  height: number
  capturedAt: string
}

export type OutboxIssue = { kind: "failed" | "conflict"; message: string }

export type CreateSurveyBody = {
  stateId: string
  districtId: string
  ulbId: string
  wardId: string
  propertyId: string
  assessmentYear: SurveyRecord["assessmentYear"]
}

export type OutboxEntry = {
  surveyId: string
  /** Set while the survey exists only on this device. */
  local: { create: CreateSurveyBody; record: SurveyRecord } | null
  children: ChildOp[]
  photos: QueuedPhoto[]
  /** ISO time the surveyor asked to submit. Submission is sent only after everything above is confirmed. */
  submitQueuedAt: string | null
  issue: OutboxIssue | null
}

export const LOCAL_ID_PREFIX = "local-"

export function isLocalId(id: string): boolean {
  return id.startsWith(LOCAL_ID_PREFIX)
}

export function emptyEntry(surveyId: string): OutboxEntry {
  return { surveyId, local: null, children: [], photos: [], submitQueuedAt: null, issue: null }
}

export function isEntryEmpty(entry: OutboxEntry): boolean {
  return (
    !entry.local && entry.children.length === 0 && entry.photos.length === 0 && !entry.submitQueuedAt && !entry.issue
  )
}

/** Coalesces edits so each row has at most one queued operation. */
export function enqueueChild(ops: readonly ChildOp[], next: ChildOp): ChildOp[] {
  const index = ops.findIndex((op) => op.kind === next.kind && op.id === next.id)
  const existing = index < 0 ? undefined : ops[index]
  if (!existing) return [...ops, next]
  const without = ops.filter((_, i) => i !== index)
  if (next.action === "delete") {
    // The server never saw this row, so there is nothing to delete there.
    return existing.action === "create" ? without : [...without, next]
  }
  const merged = existing.action === "create" ? ({ ...next, action: "create" } as ChildOp) : next
  return ops.map((op, i) => (i === index ? merged : op))
}

/**
 * Removes a confirmed operation. The surveyor may have edited or deleted the same row while the request was
 * running, in which case the newer intent is kept and pointed at the server row.
 */
export function completeChild(ops: readonly ChildOp[], sent: ChildOp, serverId: string): ChildOp[] {
  const current = ops.find((op) => op.kind === sent.kind && op.id === sent.id)
  if (current === sent) return ops.filter((op) => op !== sent)
  if (sent.action !== "create") return [...ops]
  if (!current) return [...ops, { kind: sent.kind, action: "delete", id: serverId }]
  return ops.map((op) => (op === current ? ({ ...current, action: "update", id: serverId } as ChildOp) : op))
}

export function hasQueuedWork(entry: OutboxEntry): boolean {
  return Boolean(entry.local) || entry.children.length > 0 || entry.photos.length > 0 || entry.submitQueuedAt !== null
}

/** A retake replaces the queued photo of the same type. Returns the files that are no longer needed. */
export function enqueuePhoto(
  photos: readonly QueuedPhoto[],
  next: QueuedPhoto
): { photos: QueuedPhoto[]; dropped: QueuedPhoto[] } {
  const dropped = photos.filter((photo) => photo.photoType === next.photoType)
  return { photos: [...photos.filter((photo) => photo.photoType !== next.photoType), next], dropped }
}

/** Queued rows sort after every saved row, so an offline owner never takes over as Owner 1. */
function queuedRowTime(position: number): string {
  return `9999-12-31T00:00:00.${String(Math.min(position, 999)).padStart(3, "0")}Z`
}

/** Server record plus queued rows, so the form shows what the surveyor entered while offline. */
export function overlayEntry(
  record: SurveyRecord,
  entry: OutboxEntry | undefined,
  /** Device row id to server row id, for rows confirmed a moment ago. Prevents showing the same row twice. */
  serverIds?: ReadonlyMap<string, string>
): SurveyRecord {
  if (!entry || entry.children.length === 0) return record
  let coOwners = record.coOwners
  let floors = record.floors
  let rentals = record.rentals ?? []
  for (const queued of entry.children) {
    const op = { ...queued, id: serverIds?.get(queued.id) ?? queued.id }
    if (op.action === "delete") {
      if (op.kind === "owner") coOwners = coOwners.filter((row) => row.id !== op.id)
      else if (op.kind === "rental") rentals = rentals.filter((row) => row.id !== op.id)
      else floors = floors.filter((row) => row.id !== op.id)
      continue
    }
    if (op.kind === "owner") {
      const previous = coOwners.find((row) => row.id === op.id)
      const row: SurveyCoOwner = {
        id: op.id,
        surveyId: record.id,
        ownerIndex: previous?.ownerIndex ?? coOwners.reduce((max, item) => Math.max(max, item.ownerIndex), 0) + 1,
        createdAt: previous?.createdAt ?? queuedRowTime(coOwners.length),
        ...op.body,
      }
      coOwners = previous ? coOwners.map((item) => (item.id === op.id ? row : item)) : [...coOwners, row]
    } else if (op.kind === "rental") {
      const previous = rentals.find((row) => row.id === op.id)
      const row: SurveyRental = {
        id: op.id,
        surveyId: record.id,
        createdAt: previous?.createdAt ?? queuedRowTime(rentals.length),
        ...op.body,
      }
      rentals = previous ? rentals.map((item) => (item.id === op.id ? row : item)) : [...rentals, row]
    } else {
      const row: SurveyFloor = { id: op.id, surveyId: record.id, ...op.body }
      floors = floors.some((item) => item.id === op.id)
        ? floors.map((item) => (item.id === op.id ? row : item))
        : [...floors, row]
    }
  }
  return { ...record, coOwners, floors, rentals }
}

function same(a: string | null | undefined, b: string | null | undefined): boolean {
  return (a ?? "").trim() === (b ?? "").trim()
}

/**
 * A create that timed out may already be on the server. Finding the same row means it must not be sent again.
 * Floors are unique per position, usage and construction; owners are matched on every entered field.
 */
export function findExistingChild(record: SurveyRecord, op: ChildOp): string | null {
  if (op.action !== "create") return null
  if (op.kind === "owner") {
    const row = record.coOwners.find(
      (item) =>
        same(item.name, op.body.name) &&
        same(item.fatherOrHusbandName, op.body.fatherOrHusbandName) &&
        same(item.mobile, op.body.mobile) &&
        same(item.alternateMobile, op.body.alternateMobile)
    )
    return row?.id ?? null
  }
  if (op.kind === "rental") {
    const row = (record.rentals ?? []).find(
      (item) =>
        same(item.tenantName, op.body.tenantName) &&
        same(item.monthlyRent, op.body.monthlyRent) &&
        same(item.rentedPortion, op.body.rentedPortion) &&
        same(item.floorId, op.body.floorId) &&
        same(item.tenantMobile, op.body.tenantMobile)
    )
    return row?.id ?? null
  }
  const row = record.floors.find(
    (item) =>
      item.floorPosition === op.body.floorPosition &&
      item.usageFactor === op.body.usageFactor &&
      item.constructionType === op.body.constructionType
  )
  return row?.id ?? null
}

export type PhotoSend = { mode: "skip" } | { mode: "create" } | { mode: "replace"; photoId: string }

/** Decides how to send a queued photo against what the server already holds for that slot. */
export function photoSendMode(record: SurveyRecord, photo: QueuedPhoto): PhotoSend {
  const existing = record.photos.filter((row) => row.photoType === photo.photoType).at(-1)
  if (!existing) return { mode: "create" }
  const alreadySent =
    Boolean(existing.objectKey) &&
    existing.capturedAt !== null &&
    new Date(existing.capturedAt).getTime() === new Date(photo.capturedAt).getTime()
  return alreadySent ? { mode: "skip" } : { mode: "replace", photoId: existing.id }
}

export type OfflineState = "savedLocally" | "waiting" | "syncing" | "synced" | "failed" | "conflict"

export const OFFLINE_STATE_LABELS: Record<OfflineState, string> = {
  savedLocally: "Saved on this device",
  waiting: "Waiting to sync",
  syncing: "Syncing",
  synced: "Synced",
  failed: "Sync failed",
  conflict: "Conflict: review needed",
}

export function offlineState(input: {
  hasWork: boolean
  issue: OutboxIssue | null
  syncing: boolean
  online: boolean
}): OfflineState {
  if (input.syncing) return "syncing"
  if (input.issue) return input.issue.kind
  if (!input.hasWork) return "synced"
  return input.online ? "waiting" : "savedLocally"
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Reads a stored entry. A damaged value returns null and is left on disk rather than half-applied. */
export function parseEntry(raw: string): OutboxEntry | null {
  try {
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value) || typeof value.surveyId !== "string") return null
    if (!Array.isArray(value.children) || !Array.isArray(value.photos)) return null
    return { ...emptyEntry(value.surveyId), ...(value as Partial<OutboxEntry>) }
  } catch {
    return null
  }
}
