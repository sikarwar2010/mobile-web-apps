import { Icon, Text } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { apiUrl, getApiAuthHeader } from "@/services/api/client"
import { colors, radius, spacing } from "@/theme"
import { Image } from "expo-image"
import { useEffect, useState, type ReactNode } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { optionLabel } from "../lib/labels"
import { photoPreviewPath } from "../lib/photo-upload"
import type { SurveyPhoto } from "../types"

export function PhotoFrame({ children }: { children: ReactNode }) {
  return <View style={styles.frame}>{children}</View>
}

/** A stored photo, loaded through the API with the signed-in user's token. */
export function ServerPhoto({ photo }: { photo: SurveyPhoto }) {
  const { t } = useI18n()
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [headers, setHeaders] = useState<Record<string, string> | null>(null)
  // Session tokens are short-lived, so each load attempt asks for a current one.
  useEffect(() => {
    let cancelled = false
    void getApiAuthHeader().then(
      (next) => {
        if (!cancelled) setHeaders(next)
      },
      () => {
        if (!cancelled) setFailed(true)
      }
    )
    return () => {
      cancelled = true
    }
  }, [attempt, photo.objectKey])

  if (failed) {
    return (
      <PhotoFrame>
        <Pressable
          accessibilityRole="button"
          style={styles.message}
          onPress={() => {
            setFailed(false)
            setHeaders(null)
            setAttempt((value) => value + 1)
          }}
        >
          <Icon name="broken-image" size={28} color={colors.textSecondary} />
          <Text variant="caption" tone="secondary">
            {t("Photo could not be loaded. Tap to try again.")}
          </Text>
        </Pressable>
      </PhotoFrame>
    )
  }
  return (
    <PhotoFrame>
      {headers ? (
        <Image
          source={{ uri: apiUrl(photoPreviewPath(photo.id, photo.objectKey)), headers }}
          style={styles.image}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={150}
          accessibilityLabel={optionLabel(photo.photoType)}
          onError={() => setFailed(true)}
        />
      ) : null}
    </PhotoFrame>
  )
}

const styles = StyleSheet.create({
  frame: {
    aspectRatio: 16 / 10,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  image: { width: "100%", height: "100%" },
  message: {
    flex: 1,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    padding: spacing.lg,
  },
})
