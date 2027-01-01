import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { SurveyPatch, SurveyPhoto, SurveyRecord } from "../types.ts"
import { conflictingFields, forgetKeys, rememberBase, rememberSent } from "./conflicts.ts"
import {
  completeChild,
  emptyEntry,
  enqueueChild,
  enqueuePhoto,
  findExistingChild,
  offlineState,
  overlayEntry,
  parseEntry,
  photoSendMode,
  type ChildOp,
  type OutboxEntry,
  type QueuedPhoto,
} from "./outbox.ts"
import { syncBackoffMs, syncSurvey, type SyncApi, type SyncStorage } from "./sync-survey.ts"

const owner = { name: "Asha", fatherOrHusbandName: "Ram", mobile: "9000000001", alternateMobile: null }
const createOwnerOp: ChildOp = { kind: "owner", action: "create", id: "local-o1", body: owner }
const photo: QueuedPhoto = {
  id: "p1",
  photoType: "FRONT",
  uri: "file:///a.jpg",
  width: 10,
  height: 10,
  capturedAt: "2026-12-28T05:00:00.000Z",
}

function survey(partial: Partial<SurveyRecord> = {}): SurveyRecord {
  return {
    id: "s1",
    propertyId: "P1",
    surveyStatus: "DRAFT",
    qcStatus: "PENDING",
    respondentName: null,
    houseDoorNo: "12",
    plotAreaSqFt: "100.00",
    createdAt: "2026-12-01T00:00:00.000Z",
    floors: [],
    coOwners: [],
    photos: [],
    ...partial,
  } as SurveyRecord
}

class Failure extends Error {
  readonly retryable: boolean
  readonly statusCode: number
  constructor(statusCode: number, retryable: boolean, message = "failed") {
    super(message)
    this.statusCode = statusCode
    this.retryable = retryable
  }
}
const offline = () => new Failure(0, true, "offline")

function harness(entry: OutboxEntry, server: SurveyRecord, patch: SurveyPatch = {}) {
  const entries = new Map([[entry.surveyId, entry]])
  const patches = new Map([[entry.surveyId, patch]])
  const calls: string[] = []
  const fail = new Map<string, () => Error>()
  let record = server
  const call = async <T>(name: string, result: () => T): Promise<T> => {
    calls.push(name)
    const error = fail.get(name)
    if (error) throw error()
    return result()
  }
  const savedPhoto = (id: string, sent: QueuedPhoto): SurveyPhoto => {
    const row = {
      id,
      surveyId: record.id,
      photoType: sent.photoType,
      objectKey: "k",
      capturedAt: sent.capturedAt,
      createdAt: "",
    }
    record = { ...record, photos: [...record.photos.filter((item) => item.id !== id), row] }
    return row
  }
  const api: SyncApi = {
    createSurvey: () => call("createSurvey", () => ({ id: record.id })),
    getRecord: () => call("getRecord", () => record),
    patchSurvey: () => call("patchSurvey", () => null),
    createOwner: (surveyId, body) =>
      call("createOwner", () => {
        const row = { id: "srv-o1", surveyId, ownerIndex: 1, createdAt: "", ...body }
        record = { ...record, coOwners: [...record.coOwners, row] }
        return row
      }),
    updateOwner: () => call("updateOwner", () => null),
    deleteOwner: () => call("deleteOwner", () => null),
    createFloor: (surveyId, body) => call("createFloor", () => ({ id: "srv-f1", surveyId, ...body })),
    updateFloor: () => call("updateFloor", () => null),
    deleteFloor: () => call("deleteFloor", () => null),
    createRental: (surveyId, body) =>
      call("createRental", () => {
        const row = { id: "srv-r1", surveyId, createdAt: "", ...body }
        record = { ...record, rentals: [...(record.rentals ?? []), row] }
        return row
      }),
    updateRental: () => call("updateRental", () => null),
    deleteRental: () => call("deleteRental", () => null),
    uploadPhoto: (_id, sent) => call("uploadPhoto", () => savedPhoto("srv-p1", sent)),
    replacePhoto: (_id, photoId, sent) => call("replacePhoto", () => savedPhoto(photoId, sent)),
    submit: () => call("submit", () => null),
    describe: (error) =>
      error instanceof Failure
        ? { retryable: error.retryable, statusCode: error.statusCode, message: error.message }
        : { retryable: false, statusCode: 0, message: String(error) },
  }
  const discarded: string[] = []
  const get = (id: string) => entries.get(id) ?? emptyEntry(id)
  const storage: SyncStorage = {
    getEntry: get,
    updateEntry: async (id, change) => void entries.set(id, change(get(id))),
    adoptServerId: async (localId, serverId) => {
      entries.set(serverId, { ...get(localId), surveyId: serverId, local: null })
      patches.set(serverId, patches.get(localId) ?? {})
      entries.delete(localId)
      patches.delete(localId)
    },
    rowSaved: async () => undefined,
    loadPatch: async (id) => ({ patch: patches.get(id) ?? {}, base: { respondentName: [null] } }),
    clearPatch: async (id) => void patches.delete(id),
    discardPhotoFile: (item) => void discarded.push(item.id),
  }
  return {
    calls,
    fail,
    entries,
    patches,
    discarded,
    api,
    storage,
    get,
    run: (includeFields = true) => syncSurvey(entry.surveyId, api, storage, { includeFields }),
  }
}

describe("queued owner and floor changes", () => {
  it("keeps one operation per row", () => {
    const edited = { ...owner, name: "Asha Devi" }
    const ops = enqueueChild([createOwnerOp], { kind: "owner", action: "update", id: "local-o1", body: edited })
    assert.deepEqual(ops, [{ kind: "owner", action: "create", id: "local-o1", body: edited }])
    assert.deepEqual(enqueueChild(ops, { kind: "owner", action: "delete", id: "local-o1" }), [])
  })

  it("keeps a delete for a row the server has", () => {
    const ops = enqueueChild([{ kind: "owner", action: "update", id: "srv", body: owner }], {
      kind: "owner",
      action: "delete",
      id: "srv",
    })
    assert.deepEqual(ops, [{ kind: "owner", action: "delete", id: "srv" }])
  })

  it("keeps edits made while the create request was running", () => {
    const edited: ChildOp = { kind: "owner", action: "create", id: "local-o1", body: { ...owner, name: "New" } }
    assert.deepEqual(completeChild([edited], createOwnerOp, "srv"), [{ ...edited, action: "update", id: "srv" }])
    assert.deepEqual(completeChild([], createOwnerOp, "srv"), [{ kind: "owner", action: "delete", id: "srv" }])
    assert.deepEqual(completeChild([createOwnerOp], createOwnerOp, "srv"), [])
  })

  it("shows queued rows on the record after the saved ones", () => {
    const saved = { id: "a", surveyId: "s1", ownerIndex: 1, createdAt: "2026-12-02T00:00:00.000Z", ...owner }
    const shown = overlayEntry(survey({ coOwners: [saved] }), { ...emptyEntry("s1"), children: [createOwnerOp] })
    assert.deepEqual(
      shown.coOwners.map((row) => row.id),
      ["a", "local-o1"]
    )
    assert.ok(shown.coOwners[1]!.createdAt > saved.createdAt)
  })

  it("does not show a row twice while its confirmation is being recorded", () => {
    const row = { id: "srv", surveyId: "s1", ownerIndex: 1, createdAt: "", ...owner }
    const entry = { ...emptyEntry("s1"), children: [createOwnerOp] }
    const shown = overlayEntry(survey({ coOwners: [row] }), entry, new Map([["local-o1", "srv"]]))
    assert.deepEqual(
      shown.coOwners.map((item) => item.id),
      ["srv"]
    )
  })

  it("recognises a create that already reached the server", () => {
    const row = { id: "srv", surveyId: "s1", ownerIndex: 1, createdAt: "", ...owner }
    assert.equal(findExistingChild(survey({ coOwners: [row] }), createOwnerOp), "srv")
    assert.equal(findExistingChild(survey(), createOwnerOp), null)
  })
})

describe("queued photos", () => {
  it("replaces a queued photo of the same type and reports the unused file", () => {
    const retake = { ...photo, id: "p2" }
    assert.deepEqual(enqueuePhoto([photo], retake), { photos: [retake], dropped: [photo] })
  })

  it("does not resend a photo the server already stored", () => {
    const row = {
      id: "x",
      surveyId: "s1",
      photoType: "FRONT" as const,
      objectKey: "k",
      capturedAt: photo.capturedAt,
      createdAt: "",
    }
    assert.deepEqual(photoSendMode(survey(), photo), { mode: "create" })
    assert.deepEqual(photoSendMode(survey({ photos: [row] }), photo), { mode: "skip" })
    assert.deepEqual(photoSendMode(survey({ photos: [{ ...row, capturedAt: null }] }), photo), {
      mode: "replace",
      photoId: "x",
    })
  })
})

describe("conflict detection", () => {
  const base = rememberBase({}, survey(), { respondentName: "Mine", plotAreaSqFt: 120 })

  it("accepts an unchanged server row, whatever the decimal format", () => {
    assert.deepEqual(conflictingFields(survey(), { respondentName: "Mine", plotAreaSqFt: 120 }, base), [])
  })

  it("reports a field changed by someone else", () => {
    assert.deepEqual(conflictingFields(survey({ respondentName: "Theirs" }), { respondentName: "Mine" }, base), [
      "respondentName",
    ])
  })

  it("does not report our own value stored by a request whose response was lost", () => {
    const sent = rememberSent(base, { respondentName: "First try" })
    assert.deepEqual(conflictingFields(survey({ respondentName: "First try" }), { respondentName: "Mine" }, sent), [])
  })

  it("treats a GPS reading as one value", () => {
    const mine = { latitude: 27.5587, longitude: 78.6654, gpsAccuracyMeters: 5, capturedAt: "2026-12-28T19:27:40.000Z" }
    const known = rememberBase({}, survey(), mine)
    const samePoint = survey({ ...mine, gpsAccuracyMeters: 9, capturedAt: "2026-12-28T19:26:14.000Z" })
    assert.deepEqual(conflictingFields(samePoint, mine, known), [])
    assert.deepEqual(conflictingFields(survey({ ...mine, latitude: 27.9 }), mine, known), Object.keys(mine))
  })

  it("keeps the first known value and drops confirmed keys", () => {
    const again = rememberBase(base, survey({ respondentName: "Mine" }), { respondentName: "Later" })
    assert.deepEqual(again.respondentName, [null])
    assert.deepEqual(forgetKeys(base, {}), {})
  })
})

describe("syncSurvey", () => {
  const full: OutboxEntry = {
    ...emptyEntry("s1"),
    children: [createOwnerOp],
    photos: [photo],
    submitQueuedAt: "2026-12-28T06:00:00.000Z",
  }

  it("sends fields, owners, photos, then the submission", async () => {
    const h = harness(full, survey(), { respondentName: "Mine" })
    const result = await h.run()
    assert.equal(result.status, "synced")
    assert.deepEqual(h.calls, ["getRecord", "patchSurvey", "createOwner", "uploadPhoto", "submit", "getRecord"])
    assert.deepEqual(h.get("s1"), emptyEntry("s1"))
    assert.deepEqual(h.discarded, ["p1"])
  })

  it("never submits when a photo has not been stored", async () => {
    const h = harness(full, survey())
    h.fail.set("uploadPhoto", offline)
    assert.equal((await h.run()).status, "retry")
    assert.ok(!h.calls.includes("submit"))
    assert.equal(h.get("s1").photos.length, 1)
    assert.equal(h.get("s1").children.length, 0)
    assert.deepEqual(h.discarded, [])
  })

  it("resumes after a failure without repeating confirmed steps", async () => {
    const h = harness(full, survey())
    h.fail.set("submit", offline)
    await h.run()
    h.fail.clear()
    h.calls.length = 0
    assert.equal((await h.run()).status, "synced")
    assert.deepEqual(h.calls, ["getRecord", "submit", "getRecord"])
  })

  it("registers a device survey once, even when the first response was lost", async () => {
    const entry: OutboxEntry = {
      ...full,
      surveyId: "local-1",
      local: { create: { propertyId: "TEMP-1" } as never, record: survey({ id: "local-1" }) },
    }
    const h = harness(entry, survey(), { respondentName: "Mine" })
    h.fail.set("createSurvey", () => new Failure(409, false, "exists"))
    const result = await h.run()
    assert.equal(result.status, "synced")
    assert.equal(result.surveyId, "s1")
    assert.equal(h.entries.has("local-1"), false)
    assert.ok(h.calls.includes("patchSurvey"))
  })

  it("stops on a conflicting field and keeps the typed value", async () => {
    const h = harness(emptyEntry("s1"), survey({ respondentName: "Theirs" }), { respondentName: "Mine" })
    assert.equal((await h.run()).status, "blocked")
    assert.ok(!h.calls.includes("patchSurvey"))
    assert.equal(h.get("s1").issue?.kind, "conflict")
    assert.deepEqual(h.patches.get("s1"), { respondentName: "Mine" })
  })

  it("keeps unsent work when the survey was locked on the server", async () => {
    const h = harness(full, survey({ surveyStatus: "APPROVED" }))
    assert.equal((await h.run()).status, "blocked")
    assert.equal(h.get("s1").children.length, 1)
    assert.equal(h.get("s1").photos.length, 1)
  })

  it("treats an already accepted submission as done", async () => {
    const h = harness({ ...emptyEntry("s1"), submitQueuedAt: "x" }, survey({ surveyStatus: "SUBMITTED" }))
    const result = await h.run()
    assert.ok(result.status === "synced" && result.submitted)
    assert.ok(!h.calls.includes("submit"))
  })

  it("does not resubmit content the server refused", async () => {
    const h = harness({ ...emptyEntry("s1"), submitQueuedAt: "x" }, survey())
    h.fail.set("submit", () => new Failure(400, false, "Side photo is required"))
    assert.equal((await h.run()).status, "blocked")
    assert.equal(h.get("s1").submitQueuedAt, null)
    assert.equal(h.get("s1").issue?.message, "Side photo is required")
  })

  it("keeps work and waits when the session expired", async () => {
    const h = harness(full, survey())
    h.fail.set("getRecord", () => new Failure(401, false))
    assert.equal((await h.run()).status, "retry")
    assert.equal(h.get("s1").issue, null)
  })

  it("stops sync and keeps drafts when the account is disabled", async () => {
    const h = harness(full, survey())
    h.fail.set(
      "getRecord",
      () => new Failure(401, false, "Your account has been disabled. Please contact the system administrator.")
    )
    const result = await h.run()
    assert.equal(result.status, "blocked")
    assert.ok(h.get("s1").children.length + h.get("s1").photos.length > 0 || h.get("s1").submitQueuedAt)
    assert.match(h.get("s1").issue?.message ?? "", /disabled/i)
  })

  it("sends an owner added while a photo was uploading", async () => {
    const h = harness({ ...emptyEntry("s1"), photos: [photo] }, survey())
    const upload = h.api.uploadPhoto
    h.api.uploadPhoto = async (id, item) => {
      await h.storage.updateEntry("s1", (e) => ({ ...e, children: enqueueChild(e.children, createOwnerOp) }))
      return upload(id, item)
    }
    await h.run()
    assert.ok(h.calls.includes("createOwner"))
    assert.deepEqual(h.get("s1"), emptyEntry("s1"))
  })

  it("ignores a delete for a row that is already gone", async () => {
    const h = harness({ ...emptyEntry("s1"), children: [{ kind: "floor", action: "delete", id: "f" }] }, survey())
    h.fail.set("deleteFloor", () => new Failure(404, false))
    assert.equal((await h.run()).status, "synced")
  })

  it("syncs a queued rental create without duplicating the tenant", async () => {
    const rentalOp: ChildOp = {
      kind: "rental",
      action: "create",
      id: "local-r1",
      body: {
        tenantName: "Ravi",
        monthlyRent: "6000.00",
        rentedPortion: "Ground floor",
        floorId: null,
        tenantMobile: null,
        tenancyStartDate: null,
        remarks: null,
      },
    }
    const h = harness({ ...emptyEntry("s1"), children: [rentalOp] }, survey({ occupancyStatus: "FULLY_RENTED" }))
    const result = await h.run()
    assert.equal(result.status, "synced")
    assert.ok(h.calls.includes("createRental"))
    assert.equal(h.calls.filter((name) => name === "createRental").length, 1)
  })

  it("sends unsent fields before a queued submission even when the caller skips fields", async () => {
    const h = harness({ ...emptyEntry("s1"), submitQueuedAt: "2026-07-01T10:00:00Z" }, survey(), {
      respondentName: "Asha",
    })
    const result = await h.run(false)
    assert.equal(result.status, "synced")
    assert.ok(h.calls.indexOf("patchSurvey") >= 0)
    assert.ok(h.calls.indexOf("patchSurvey") < h.calls.indexOf("submit"))
  })

  it("unlocks the survey when its queued submission meets a conflict", async () => {
    const h = harness(
      { ...emptyEntry("s1"), submitQueuedAt: "2026-07-01T10:00:00Z" },
      survey({ respondentName: "Changed by someone else" }),
      { respondentName: "Asha" }
    )
    const result = await h.run(false)
    assert.equal(result.status, "blocked")
    assert.ok(!h.calls.includes("submit"))
    assert.equal(h.get("s1").submitQueuedAt, null)
    assert.equal(h.get("s1").issue?.kind, "conflict")
    assert.deepEqual(h.patches.get("s1"), { respondentName: "Asha" })
  })
})

describe("offline status and storage", () => {
  it("never reports queued work as synced", () => {
    const base = { hasWork: true, issue: null, syncing: false, online: true }
    assert.equal(offlineState(base), "waiting")
    assert.equal(offlineState({ ...base, online: false }), "savedLocally")
    assert.equal(offlineState({ ...base, syncing: true }), "syncing")
    assert.equal(offlineState({ ...base, issue: { kind: "failed", message: "x" } }), "failed")
    assert.equal(offlineState({ ...base, issue: { kind: "conflict", message: "x" } }), "conflict")
    assert.equal(offlineState({ ...base, hasWork: false }), "synced")
  })

  it("rejects damaged entries", () => {
    assert.equal(parseEntry("{"), null)
    assert.equal(parseEntry('{"surveyId":"s"}'), null)
    assert.deepEqual(parseEntry(JSON.stringify(emptyEntry("s"))), emptyEntry("s"))
  })

  it("backs off up to five minutes", () => {
    assert.deepEqual([1, 2, 3, 4, 5, 9].map((n) => syncBackoffMs(n, null, () => 0)), [5000, 15000, 45000, 120000, 300000, 300000])
  })
})
