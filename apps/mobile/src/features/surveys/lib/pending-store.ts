import AsyncStorage from "@react-native-async-storage/async-storage"
import type { PatchBase } from "../offline/conflicts"
import type { SurveyPatch } from "../types"
import { isEmptyPatch, sanitizePatch } from "./patch"

/**
 * Unsent survey edits, persisted per application user so a killed app or a lost network never drops
 * typed data. The server row in PostgreSQL stays the source of truth once a save is confirmed.
 */
const PREFIX = "survey-pending:v1"
/** Server values the edits were based on, used to detect changes made elsewhere. */
const BASE_PREFIX = "survey-pending-base:v1"

function key(userId: string, surveyId: string): string {
  return `${PREFIX}:${userId}:${surveyId}`
}

function baseKey(userId: string, surveyId: string): string {
  return `${BASE_PREFIX}:${userId}:${surveyId}`
}

export async function loadPendingPatch(
  userId: string,
  surveyId: string
): Promise<{ patch: SurveyPatch; base: PatchBase }> {
  const [rawPatch, rawBase] = await Promise.all([
    AsyncStorage.getItem(key(userId, surveyId)).catch(() => null),
    AsyncStorage.getItem(baseKey(userId, surveyId)).catch(() => null),
  ])
  let patch: SurveyPatch = {}
  let base: PatchBase = {}
  try {
    if (rawPatch) patch = sanitizePatch(JSON.parse(rawPatch))
  } catch {
    // A damaged entry cannot be sent.
  }
  try {
    const parsed: unknown = rawBase ? JSON.parse(rawBase) : null
    if (typeof parsed === "object" && parsed !== null) base = parsed as PatchBase
  } catch {
    // Without a base the edit is sent as before, with no conflict check.
  }
  return { patch, base }
}

/** Returns false when the device could not store the edits, so the screen never claims they are safe. */
export async function savePendingPatch(
  userId: string,
  surveyId: string,
  patch: SurveyPatch,
  base: PatchBase
): Promise<boolean> {
  try {
    if (isEmptyPatch(patch)) {
      await AsyncStorage.multiRemove([key(userId, surveyId), baseKey(userId, surveyId)])
      return true
    }
    await AsyncStorage.multiSet([
      [key(userId, surveyId), JSON.stringify(patch)],
      [baseKey(userId, surveyId), JSON.stringify(base)],
    ])
    return true
  } catch {
    return false
  }
}

export async function clearPendingPatch(userId: string, surveyId: string): Promise<void> {
  await AsyncStorage.multiRemove([key(userId, surveyId), baseKey(userId, surveyId)]).catch(() => undefined)
}

/** Survey ids with unsent edits for this user (drives the "unsynced" badge on lists). */
export async function listPendingSurveyIds(userId: string): Promise<string[]> {
  try {
    const keys = await AsyncStorage.getAllKeys()
    const prefix = `${PREFIX}:${userId}:`
    return keys.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length))
  } catch {
    return []
  }
}
