import { spacing } from "@/theme"
import { Image } from "expo-image"
import { StyleSheet, View, type ImageStyle, type StyleProp } from "react-native"

type Props = {
  width?: number
  height?: number
  style?: StyleProp<ImageStyle>
}

/**
 * Bundled Ringerlabs logo — never use a remote URL for brand on auth screens.
 */
export function BrandLogo({ width = 220, height = 40, style }: Props) {
  return (
    <View style={styles.wrap} accessibilityRole="image" accessibilityLabel="Ringerlabs">
      <Image
        source={require("../../../../assets/logo.png")}
        style={[{ width, height }, style]}
        contentFit="contain"
        accessibilityLabel="Ringerlabs"
      />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    paddingVertical: spacing.xs,
  },
})
