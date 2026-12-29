import { Button, ConfirmSheet, FieldLabel, Icon, Notice, Pill, Sheet, Text } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { useOnline } from "@/lib/network/NetworkProvider"
import { getApiErrorMessage } from "@/services/api/client"
import { deleteSurveyPhoto } from "@/services/api/surveys"
import { colors, spacing } from "@/theme"
import { Image } from "expo-image"
import { ImageManipulator, SaveFormat } from "expo-image-manipulator"
import * as ImagePicker from "expo-image-picker"
import { useRef, useState } from "react"
import { Linking, StyleSheet, View } from "react-native"
import { useRecordCache } from "../hooks/queries"
import { optionLabel } from "../lib/labels"
import { createPhotoSlotGuard } from "../lib/photo-upload"
import { enqueuePhoto, isLocalId, OFFLINE_STATE_LABELS, offlineState } from "../offline/outbox"
import { useSync } from "../offline/SyncProvider"
import type { PhotoType, SurveyPhoto } from "../types"
import { FieldAnchor } from "./field-anchor"
import { PhotoFrame, ServerPhoto } from "./photo-image"

const PHOTO_SLOTS: { type: PhotoType; hint: string }[] = [
  { type: "FRONT", hint: "Full front of the building, taken from the street" },
  { type: "SIDE", hint: "Side of the building along the property boundary" },
]

const MAX_WIDTH = 1600
const JPEG_QUALITY = 0.7

type SlotError = { message: string; openSettings?: boolean }

async function compress(asset: ImagePicker.ImagePickerAsset): Promise<{ uri: string; width: number; height: number }> {
  const context = ImageManipulator.manipulate(asset.uri)
  if (asset.width > MAX_WIDTH) context.resize({ width: MAX_WIDTH })
  const rendered = await context.renderAsync()
  const saved = await rendered.saveAsync({ compress: JPEG_QUALITY, format: SaveFormat.JPEG })
  return { uri: saved.uri, width: saved.width, height: saved.height }
}

/**
 * Each photo is written to app storage first and then uploaded, so a lost connection or a closed app never
 * loses it. "Uploaded" is shown only for a photo the server has stored.
 */
export function PhotosStep({
  surveyId,
  photos,
  editable,
  showErrors,
}: {
  surveyId: string
  photos: SurveyPhoto[]
  editable: boolean
  showErrors: boolean
}) {
  const { t } = useI18n()
  const online = useOnline()
  const cache = useRecordCache()
  const { store, entries, syncingIds, syncOne } = useSync()
  const slots = useRef(createPhotoSlotGuard())
  const [preparing, setPreparing] = useState<PhotoType | null>(null)
  const [choosing, setChoosing] = useState<PhotoType | null>(null)
  const [deleting, setDeleting] = useState<SurveyPhoto | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [errors, setErrors] = useState<Partial<Record<PhotoType, SlotError>>>({})
  const entry = entries[surveyId]

  const upload = () => {
    if (!online || isLocalId(surveyId)) return
    void syncOne(surveyId, { includeFields: false }).catch(() => undefined)
  }

  const pick = async (type: PhotoType, source: "camera" | "library") => {
    if (!slots.current.tryAcquire(type)) return
    setErrors((prev) => ({ ...prev, [type]: undefined }))
    const fail = (error: SlotError) => setErrors((prev) => ({ ...prev, [type]: error }))
    try {
      if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync()
        if (!permission.granted) {
          fail({
            message: "Camera access is needed to photograph the property.",
            openSettings: !permission.canAskAgain,
          })
          return
        }
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: "images", quality: 1, exif: false }
      const result =
        source === "camera"
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options)
      const asset = result.canceled ? undefined : result.assets[0]
      if (!asset) return
      setPreparing(type)
      const file = await compress(asset)
      const kept = await store.keepPhoto({ ...file, photoType: type, capturedAt: new Date().toISOString() })
      const { photos: queue, dropped } = enqueuePhoto(store.get(surveyId).photos, kept)
      await store.update(surveyId, (current) => ({ ...current, photos: queue, issue: null }))
      for (const old of dropped) store.discardPhoto(old)
      upload()
    } catch {
      fail({ message: "This photo could not be saved on the phone. Check free storage and take it again." })
    } finally {
      setPreparing(null)
      slots.current.release(type)
    }
  }

  const remove = async () => {
    if (!deleting) return
    setDeleteBusy(true)
    setDeleteError(null)
    try {
      await deleteSurveyPhoto(deleting.id)
      cache.update(surveyId, (record) => ({
        ...record,
        photos: record.photos.filter((item) => item.id !== deleting.id),
      }))
      setDeleting(null)
    } catch (error) {
      setDeleteError(getApiErrorMessage(error, "Could not delete this photo. Try again."))
    } finally {
      setDeleteBusy(false)
    }
  }

  return (
    <FieldAnchor name="photos">
      <View style={styles.list}>
        {PHOTO_SLOTS.map(({ type, hint }) => {
          const stored = photos.filter((photo) => photo.photoType === type && photo.objectKey).at(-1)
          const queued = entry?.photos.find((photo) => photo.photoType === type)
          const state = queued
            ? offlineState({ hasWork: true, issue: entry?.issue ?? null, syncing: syncingIds.has(surveyId), online })
            : null
          const error = errors[type]
          return (
            <View key={type} style={styles.slot}>
              <View style={styles.header}>
                <View style={styles.flex}>
                  <FieldLabel label={optionLabel(type)} required />
                </View>
                {state ? (
                  <Pill
                    label={t(state === "syncing" ? "Uploading" : OFFLINE_STATE_LABELS[state])}
                    tone={state === "failed" ? "danger" : state === "syncing" ? "progress" : "warning"}
                  />
                ) : stored ? (
                  <Pill label={t("Uploaded")} tone="success" icon="check" />
                ) : null}
              </View>
              {queued ? (
                <PhotoFrame>
                  <Image source={{ uri: queued.uri }} style={styles.image} contentFit="cover" />
                </PhotoFrame>
              ) : stored ? (
                <ServerPhoto photo={stored} />
              ) : (
                <PhotoFrame>
                  <Icon name="photo-camera" size={32} color={colors.textSecondary} />
                  <Text variant="caption" tone="secondary" style={styles.hint}>
                    {t(hint)}
                  </Text>
                </PhotoFrame>
              )}
              {showErrors && !queued && !stored ? (
                <Text variant="caption" tone="danger">
                  {t("This photo is required.")}
                </Text>
              ) : null}
              {error ? (
                <Notice
                  tone="danger"
                  message={error.message}
                  actionLabel={error.openSettings ? "Open settings" : undefined}
                  onAction={() => void Linking.openSettings()}
                />
              ) : null}
              {queued && state === "failed" ? (
                <Notice
                  tone="danger"
                  title="Photo not uploaded"
                  message={entry?.issue?.message}
                  actionLabel="Try again"
                  onAction={upload}
                />
              ) : null}
              {editable ? (
                <View style={styles.actions}>
                  <Button
                    title={stored || queued ? "Retake" : "Add photo"}
                    icon="photo-camera"
                    variant={stored || queued ? "secondary" : "primary"}
                    loading={preparing === type}
                    disabled={preparing !== null}
                    onPress={() => setChoosing(type)}
                    style={styles.flex}
                  />
                  {stored && !queued ? (
                    <Button
                      title="Delete"
                      variant="secondary"
                      disabled={!online}
                      onPress={() => {
                        setDeleteError(null)
                        setDeleting(stored)
                      }}
                      style={styles.flex}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>
          )
        })}
      </View>
      <Sheet
        visible={choosing !== null}
        title={choosing ? optionLabel(choosing) : ""}
        onClose={() => setChoosing(null)}
      >
        <Button
          title="Take photo"
          icon="photo-camera"
          onPress={() => {
            const type = choosing
            setChoosing(null)
            if (type) void pick(type, "camera")
          }}
        />
        <Button
          title="Choose from gallery"
          icon="photo-library"
          variant="secondary"
          onPress={() => {
            const type = choosing
            setChoosing(null)
            if (type) void pick(type, "library")
          }}
        />
      </Sheet>
      <ConfirmSheet
        visible={deleting !== null}
        title="Delete this photo?"
        message="The photo is removed from the survey. You need a new one before submitting."
        confirmLabel="Delete photo"
        destructive
        busy={deleteBusy}
        error={deleteError}
        onConfirm={() => void remove()}
        onClose={() => setDeleting(null)}
      />
    </FieldAnchor>
  )
}

const styles = StyleSheet.create({
  list: { gap: spacing.xl },
  slot: { gap: spacing.sm },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  flex: { flex: 1 },
  image: { width: "100%", height: "100%" },
  hint: { textAlign: "center", paddingHorizontal: spacing.xl, paddingTop: spacing.xs },
  actions: { flexDirection: "row", gap: spacing.md },
})
