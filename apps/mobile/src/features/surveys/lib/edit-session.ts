import AsyncStorage from "@react-native-async-storage/async-storage"
import { randomUUID } from "expo-crypto"

const PREFIX = "survey-edit-session:v1"

function key(surveyId: string): string {
  return `${PREFIX}:${surveyId}`
}

export async function getOrCreateEditSessionId(surveyId: string): Promise<string> {
  const existing = await AsyncStorage.getItem(key(surveyId)).catch(() => null)
  if (existing && existing.trim()) return existing.trim()
  const created = randomUUID()
  await AsyncStorage.setItem(key(surveyId), created).catch(() => undefined)
  return created
}

export async function peekEditSessionId(surveyId: string): Promise<string | null> {
  const existing = await AsyncStorage.getItem(key(surveyId)).catch(() => null)
  return existing?.trim() || null
}

export async function clearEditSessionId(surveyId: string): Promise<void> {
  await AsyncStorage.removeItem(key(surveyId)).catch(() => undefined)
}
