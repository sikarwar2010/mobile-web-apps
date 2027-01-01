import { Button, Notice, Text } from "@/components/ui"
import { getGoogleMapsApiKey } from "@/lib/env"
import { useI18n } from "@/lib/i18n"
import { useOnline } from "@/lib/network/NetworkProvider"
import { radius, spacing } from "@/theme"
import { isMapCoordinate } from "@workspace/validation"
import { useEffect, useState } from "react"
import { Linking, Platform, StyleSheet, View } from "react-native"
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps"

/** Google reports a refused key or missing tiles only by never finishing. */
const MAP_LOAD_LIMIT_MS = 15_000

/**
 * Map preview when the build has a maps key. It is a picture of a saved point: capturing and saving the location
 * never depend on it, and the coordinates can always be opened in the phone's map app.
 */
export function SurveyLocationMap({ latitude, longitude }: { latitude: number; longitude: number }) {
  const online = useOnline()
  if (!isMapCoordinate(latitude, longitude)) {
    return <Notice tone="warning" message="These coordinates are not valid. Capture the location again." />
  }
  const point = `${latitude},${longitude}`
  const open = () => {
    const url = Platform.OS === "ios" ? `maps:0,0?q=${point}` : `geo:${point}?q=${point}`
    Linking.openURL(url).catch(() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${point}`))
  }
  return (
    <View style={styles.wrap}>
      {/* Mounting the native map without a key in the build stops the app. */}
      {getGoogleMapsApiKey() ? (
        <MapPreview key={`${point}:${online}`} latitude={latitude} longitude={longitude} online={online} />
      ) : null}
      <Button title="Open in maps" icon="map" variant="secondary" onPress={open} />
    </View>
  )
}

function MapPreview({ latitude, longitude, online }: { latitude: number; longitude: number; online: boolean }) {
  const { t } = useI18n()
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading")

  useEffect(() => {
    if (!online || state !== "loading") return
    const timer = setTimeout(() => setState("failed"), MAP_LOAD_LIMIT_MS)
    return () => clearTimeout(timer)
  }, [online, state])

  if (!online) {
    return (
      <Text variant="label" tone="secondary">
        {t("Map needs an internet connection. The coordinates are saved.")}
      </Text>
    )
  }
  return (
    <>
      <View style={styles.frame} pointerEvents="none">
        {/* liteMode draws one picture instead of a live map, which keeps low-cost phones smooth. */}
        <MapView
          provider={PROVIDER_GOOGLE}
          style={styles.map}
          liteMode
          region={{ latitude, longitude, latitudeDelta: 0.004, longitudeDelta: 0.004 }}
          onMapLoaded={() => setState("loaded")}
        >
          <Marker coordinate={{ latitude, longitude }} />
        </MapView>
      </View>
      {state === "failed" ? (
        <Text variant="label" tone="secondary">
          {t("The map could not load. The coordinates are saved.")}
        </Text>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  frame: { height: 200, borderRadius: radius.md, overflow: "hidden" },
  map: { flex: 1 },
})
