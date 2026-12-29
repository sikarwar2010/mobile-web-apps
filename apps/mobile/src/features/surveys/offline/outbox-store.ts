import AsyncStorage from "@react-native-async-storage/async-storage"
import { randomUUID } from "expo-crypto"
import { Directory, File, Paths } from "expo-file-system"
import { clearPendingPatch, listPendingSurveyIds, loadPendingPatch, savePendingPatch } from "../lib/pending-store"
import { emptyEntry, isEntryEmpty, parseEntry, type OutboxEntry, type QueuedPhoto } from "./outbox"

/** Durable per-user queue. Kept on sign-out so unsent work survives, and never read by another user. */
const PREFIX = "survey-outbox:v1"

type Snapshot = { entries: Readonly<Record<string, OutboxEntry>>; pendingFieldIds: readonly string[] }

export class OutboxStore {
  readonly userId: string
  /** Device id to server id for rows and surveys registered in this session. */
  readonly serverIds = new Map<string, string>()
  private readonly surveyIds = new Map<string, string>()
  private snapshot: Snapshot = { entries: {}, pendingFieldIds: [] }
  private listeners = new Set<() => void>()
  private writes: Promise<void> = Promise.resolve()
  private loaded: Promise<void> | null = null

  constructor(userId: string) {
    this.userId = userId
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): Snapshot => this.snapshot

  private publish(next: Partial<Snapshot>): void {
    this.snapshot = { ...this.snapshot, ...next }
    for (const listener of this.listeners) listener()
  }

  private key(surveyId: string): string {
    return `${PREFIX}:${this.userId}:${surveyId}`
  }

  load(): Promise<void> {
    this.loaded ??= (async () => {
      const prefix = `${PREFIX}:${this.userId}:`
      const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(prefix))
      const rows = keys.length ? await AsyncStorage.multiGet(keys) : []
      const entries: Record<string, OutboxEntry> = {}
      for (const [, raw] of rows) {
        const entry = raw ? parseEntry(raw) : null
        if (entry) entries[entry.surveyId] = entry
      }
      this.publish({ entries: { ...entries, ...this.snapshot.entries } })
      await this.refreshPendingFields()
    })()
    this.loaded.catch(() => {
      this.loaded = null
    })
    return this.loaded
  }

  async refreshPendingFields(): Promise<void> {
    const ids = await listPendingSurveyIds(this.userId)
    const current = this.snapshot.pendingFieldIds
    if (ids.length === current.length && ids.every((id) => current.includes(id))) return
    this.publish({ pendingFieldIds: ids })
  }

  get(surveyId: string): OutboxEntry {
    const id = this.surveyIds.get(surveyId) ?? surveyId
    return this.snapshot.entries[id] ?? emptyEntry(id)
  }

  /** Stable list key, so a form keeps its text when a row receives its server id. */
  rowKey(id: string): string {
    for (const [localId, serverId] of this.serverIds) if (serverId === id) return localId
    return id
  }

  serverSurveyId(surveyId: string): string {
    return this.surveyIds.get(surveyId) ?? surveyId
  }

  /** Rejects when the device cannot store the change, so callers can say so instead of reporting success. */
  save(entry: OutboxEntry): Promise<void> {
    const entries = { ...this.snapshot.entries }
    if (isEntryEmpty(entry)) delete entries[entry.surveyId]
    else entries[entry.surveyId] = entry
    this.publish({ entries })
    const write = this.writes.then(() =>
      isEntryEmpty(entry)
        ? AsyncStorage.removeItem(this.key(entry.surveyId))
        : AsyncStorage.setItem(this.key(entry.surveyId), JSON.stringify(entry))
    )
    this.writes = write.catch(() => undefined)
    return write
  }

  update(surveyId: string, change: (entry: OutboxEntry) => OutboxEntry): Promise<void> {
    return this.save(change(this.get(surveyId)))
  }

  async adoptServerId(localId: string, serverId: string): Promise<void> {
    const { patch } = await loadPendingPatch(this.userId, localId)
    // New location first: a crash in between leaves a duplicate that resolves to the same survey, never a loss.
    // The new server row holds only what this device sends it, so there is nothing to compare edits against.
    await savePendingPatch(this.userId, serverId, patch, {})
    const entry = this.get(localId)
    // From here on, anything still addressed to the device id lands on the server id.
    this.surveyIds.set(localId, serverId)
    await this.save({ ...entry, surveyId: serverId, local: null })
    await this.save(emptyEntry(localId))
    await clearPendingPatch(this.userId, localId)
    await this.refreshPendingFields()
  }

  private photoFolder(): Directory {
    const folder = new Directory(Paths.document, "survey-photos", this.userId)
    if (!folder.exists) folder.create({ intermediates: true })
    return folder
  }

  /** Moves a compressed photo out of the cache folder, which the system may empty at any time. */
  async keepPhoto(photo: Omit<QueuedPhoto, "id">): Promise<QueuedPhoto> {
    const id = randomUUID()
    const target = new File(this.photoFolder(), `${id}.jpg`)
    await new File(photo.uri).copy(target)
    return { ...photo, id, uri: target.uri }
  }

  discardPhoto(photo: QueuedPhoto): void {
    try {
      const file = new File(photo.uri)
      if (file.exists) file.delete()
    } catch {
      // A leftover file takes space but holds no unsent work.
    }
  }
}
