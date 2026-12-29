import { Button } from "@/components/ui"
import { getGoogleMapsApiKey } from "@/lib/env"
import { radius, spacing } from "@/theme"
import { Linking, Platform, StyleSheet, View } from "react-native"
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps"

/** Map preview when the build has a maps key. The coordinates can always be opened in the phone's map app. */
export function SurveyLocationMap({ latitude, longitude }: { latitude: number; longitude: number }) {
  const point = `${latitude},${longitude}`
  const open = () => {
    const url = Platform.OS === "ios" ? `maps:0,0?q=${point}` : `geo:${point}?q=${point}`
    Linking.openURL(url).catch(() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${point}`))
  }
  return (
    <View style={styles.wrap}>
      {getGoogleMapsApiKey() ? (
        <View style={styles.frame} pointerEvents="none">
          <MapView
            provider={PROVIDER_GOOGLE}
            style={styles.map}
            liteMode
            region={{ latitude, longitude, latitudeDelta: 0.004, longitudeDelta: 0.004 }}
          >
            <Marker coordinate={{ latitude, longitude }} />
          </MapView>
        </View>
      ) : null}
      <Button title="Open in maps" icon="map" variant="secondary" onPress={open} />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  frame: { height: 200, borderRadius: radius.md, overflow: "hidden" },
  map: { flex: 1 },
})
