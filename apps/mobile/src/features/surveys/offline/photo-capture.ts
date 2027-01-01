import AsyncStorage from "@react-native-async-storage/async-storage"
import { ImageManipulator, SaveFormat } from "expo-image-manipulator"
import * as ImagePicker from "expo-image-picker"
import type { PhotoType } from "../types"
import { enqueuePhoto } from "./outbox"
import type { OutboxStore } from "./outbox-store"

const MAX_WIDTH = 1600
const JPEG_QUALITY = 0.7

type Capture = { surveyId: string; photoType: PhotoType; startedAt: string }
type Asset = Pick<ImagePicker.ImagePickerAsset, "uri" | "width">

const key = (userId: string) => `photo-capture:v1:${userId}`

/** Shrinks a photo, copies it to durable app storage and queues it for its slot. */
export async function queuePhoto(store: OutboxStore, capture: Capture, asset: Asset): Promise<void> {
  const context = ImageManipulator.manipulate(asset.uri)
  if (asset.width > MAX_WIDTH) context.resize({ width: MAX_WIDTH })
  const rendered = await context.renderAsync()
  const saved = await rendered.saveAsync({ compress: JPEG_QUALITY, format: SaveFormat.JPEG })
  const kept = await store.keepPhoto({
    uri: saved.uri,
    width: saved.width,
    height: saved.height,
    photoType: capture.photoType,
    capturedAt: capture.startedAt,
  })
  const { photos, dropped } = enqueuePhoto(store.get(capture.surveyId).photos, kept)
  await store.update(capture.surveyId, (current) => ({ ...current, photos, issue: null }))
  for (const old of dropped) store.discardPhoto(old)
}

/** Written before the camera opens, because Android may close the app while the camera is in front. */
export async function rememberCapture(userId: string, capture: Capture): Promise<void> {
  await AsyncStorage.setItem(key(userId), JSON.stringify(capture)).catch(() => undefined)
}

export async function forgetCapture(userId: string): Promise<void> {
  await AsyncStorage.removeItem(key(userId)).catch(() => undefined)
}

/**
 * Queues the photo Android kept for an app it closed behind the camera. Returns its survey id, or null.
 * Without a waiting result the note stays: it is only ever used together with a result, and the next capture replaces it.
 */
export async function recoverCapture(store: OutboxStore): Promise<string | null> {
  const raw = await AsyncStorage.getItem(key(store.userId))
  if (!raw) return null
  const result = await ImagePicker.getPendingResultAsync()
  if (!result) return null
  if (!("code" in result) && !result.canceled && result.assets[0]) {
    const capture = JSON.parse(raw) as Capture
    await queuePhoto(store, capture, result.assets[0])
    await forgetCapture(store.userId)
    return store.serverSurveyId(capture.surveyId)
  }
  await forgetCapture(store.userId)
  return null
}
