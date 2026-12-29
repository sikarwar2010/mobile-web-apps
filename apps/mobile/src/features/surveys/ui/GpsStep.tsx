import { Button, DetailRow, ListGroup, Notice, Pill, Text } from "@/components/ui"
import { formatDateTime } from "@/lib/format-date"
import { useI18n } from "@/lib/i18n"
import { spacing } from "@/theme"
import * as Location from "expo-location"
import { useCallback, useEffect, useRef, useState } from "react"
import { Linking, StyleSheet, View } from "react-native"
import { gpsFreshnessWarning } from "../lib/gps-freshness"
import type { SurveyEditableFields, SurveyPatch } from "../types"
import { FieldAnchor } from "./field-anchor"
import { SurveyLocationMap } from "./SurveyLocationMap"

const GPS_TIMEOUT_MS = 20_000
/** Above this radius the point may fall on a neighbouring property. Advice only, never a block. */
const GOOD_ACCURACY_METERS = 20

type GpsError = { message: string; openSettings: boolean }

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error("Location failed"))
      }
    )
  })
}

function toNumber(value: SurveyEditableFields["latitude"]): number | null {
  if (value === null) return null
  const n = typeof value === "number" ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

export function GpsStep({
  fields,
  editable,
  error: fieldError,
  onCapture,
}: {
  fields: SurveyEditableFields
  editable: boolean
  error?: string
  onCapture: (patch: SurveyPatch) => void
}) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<GpsError | null>(null)
  const lat = toNumber(fields.latitude)
  const lng = toNumber(fields.longitude)
  const accuracy = toNumber(fields.gpsAccuracyMeters)
  const freshness = gpsFreshnessWarning(fields.capturedAt)
  const autoStarted = useRef(false)

  const capture = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      if (!(await Location.hasServicesEnabledAsync())) {
        setError({
          message: "Location is turned off on this phone. Turn it on and try again.",
          openSettings: false,
        })
        return
      }
      const permission = await Location.requestForegroundPermissionsAsync()
      if (permission.status !== Location.PermissionStatus.GRANTED) {
        setError({
          message: "Location permission is needed to record where the property is.",
          openSettings: !permission.canAskAgain,
        })
        return
      }
      const position = await withTimeout(
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
          // With the prompt on, Android refuses to read GPS at all when network location is off, which is
          // always the case without a connection. The GPS chip does not need it.
          mayShowUserSettingsDialog: false,
        }),
        GPS_TIMEOUT_MS
      )
      onCapture({
        latitude: Number(position.coords.latitude.toFixed(7)),
        longitude: Number(position.coords.longitude.toFixed(7)),
        gpsAccuracyMeters: position.coords.accuracy !== null ? Number(position.coords.accuracy.toFixed(2)) : null,
        capturedAt: new Date(position.timestamp).toISOString(),
        gpsSource: "DEVICE",
      })
    } catch (e) {
      const timedOut = e instanceof Error && e.message === "timeout"
      setError({
        message: timedOut
          ? "No GPS signal yet. Move to an open area and try again."
          : "The location could not be read. Try again.",
        openSettings: false,
      })
    } finally {
      setBusy(false)
    }
  }, [onCapture])

  useEffect(() => {
    if (!editable || lat !== null || autoStarted.current) return
    autoStarted.current = true
    void capture()
  }, [capture, editable, lat])

  const captured = lat !== null && lng !== null
  return (
    <FieldAnchor name="latitude">
      <View style={styles.wrap}>
        {busy ? (
          <Pill label={t("Finding your location…")} tone="progress" icon="gps-not-fixed" />
        ) : captured ? (
          <Pill label={t("Location captured")} tone="success" icon="gps-fixed" />
        ) : (
          <Pill label={t("Location not captured")} icon="gps-off" />
        )}
        {captured ? (
          <>
            <ListGroup>
              <DetailRow label="Latitude" value={lat.toFixed(6)} />
              <DetailRow label="Longitude" value={lng.toFixed(6)} />
              <DetailRow label="Accuracy" value={accuracy === null ? null : `± ${accuracy.toFixed(1)} m`} />
              <DetailRow label="Captured" value={formatDateTime(fields.capturedAt)} />
            </ListGroup>
            {accuracy !== null && accuracy > GOOD_ACCURACY_METERS ? (
              <Notice
                tone="warning"
                message="The signal was weak, so the point may be off. Capture again in an open spot near the entrance."
              />
            ) : null}
            {freshness ? <Notice tone="warning" message={freshness} /> : null}
            <SurveyLocationMap latitude={lat} longitude={lng} />
          </>
        ) : (
          <Text variant="body" tone="secondary">
            {t("Stand at the property entrance, then capture the location.")}
          </Text>
        )}
        {error ? (
          <Notice
            tone="danger"
            message={error.message}
            actionLabel={error.openSettings ? "Open settings" : undefined}
            onAction={() => void Linking.openSettings()}
          />
        ) : fieldError && !captured ? (
          <Text variant="caption" tone="danger">
            {t(fieldError)}
          </Text>
        ) : null}
        {editable ? (
          <Button
            title={captured ? "Capture again" : error ? "Try again" : "Capture location"}
            icon="my-location"
            loading={busy}
            variant={captured ? "secondary" : "primary"}
            onPress={() => void capture()}
          />
        ) : null}
      </View>
    </FieldAnchor>
  )
}

const styles = StyleSheet.create({ wrap: { gap: spacing.lg } })
