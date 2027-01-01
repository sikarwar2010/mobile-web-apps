import { isTemporaryFailure } from "@/services/api/client"
import AsyncStorage from "@react-native-async-storage/async-storage"

/**
 * Last successful server response per query, kept so assigned work can be opened without a connection.
 * Copies are scoped to one signed-in user and deleted on sign-out. They are never treated as newer than the server.
 */
const PREFIX = "offline-copy:v1"
const MAX_COPIES = 120

function indexKey(owner: string): string {
  return `${PREFIX}:${owner}:index`
}

function copyKey(owner: string, name: string): string {
  return `${PREFIX}:${owner}:data:${name}`
}

let writes: Promise<void> = Promise.resolve()

async function readIndex(owner: string): Promise<Record<string, number>> {
  try {
    const parsed: unknown = JSON.parse((await AsyncStorage.getItem(indexKey(owner))) ?? "{}")
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

export function saveOfflineCopy(owner: string, name: string, value: unknown): Promise<void> {
  writes = writes.then(async () => {
    try {
      await AsyncStorage.setItem(copyKey(owner, name), JSON.stringify(value))
      const index = await readIndex(owner)
      index[name] = Date.now()
      const oldest = Object.entries(index)
        .sort((a, b) => a[1] - b[1])
        .slice(0, Math.max(0, Object.keys(index).length - MAX_COPIES))
        .map(([key]) => key)
      for (const key of oldest) delete index[key]
      if (oldest.length) await AsyncStorage.multiRemove(oldest.map((key) => copyKey(owner, key)))
      await AsyncStorage.setItem(indexKey(owner), JSON.stringify(index))
    } catch {
      // A missing copy only means this screen needs a connection next time.
    }
  })
  return writes
}

export async function readOfflineCopy<T>(owner: string, name: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(copyKey(owner, name))
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

/** Server first. The stored copy is used only when the server could not answer. A refusal (401, 403) still shows. */
export async function withOfflineCopy<T>(owner: string, name: string, load: () => Promise<T>): Promise<T> {
  try {
    const value = await load()
    void saveOfflineCopy(owner, name, value)
    return value
  } catch (error) {
    if (!isTemporaryFailure(error)) throw error
    const copy = await readOfflineCopy<T>(owner, name)
    if (copy === null) throw error
    return copy
  }
}

export async function clearOfflineCopies(owner: string): Promise<void> {
  writes = writes.then(async () => {
    try {
      const keys = await AsyncStorage.getAllKeys()
      await AsyncStorage.multiRemove(keys.filter((key) => key.startsWith(`${PREFIX}:${owner}:`)))
    } catch {
      // Keys stay scoped to this user even when removal fails.
    }
  })
  return writes
}
