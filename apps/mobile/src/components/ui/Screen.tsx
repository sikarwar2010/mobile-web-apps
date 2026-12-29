import { colors, radius, spacing } from "@/theme"
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, type ViewProps } from "react-native"
import { SafeAreaView, type Edge } from "react-native-safe-area-context"

type Props = ViewProps & {
  scroll?: boolean
  padded?: boolean
  keyboard?: boolean
  /** Screens inside the tab bar pass `["top", "left", "right"]`: the bar already covers the bottom inset. */
  edges?: readonly Edge[]
  children: React.ReactNode
}

const ALL_EDGES: readonly Edge[] = ["top", "left", "right", "bottom"]
export const TAB_EDGES: readonly Edge[] = ["top", "left", "right"]

export function Screen({
  scroll = false,
  padded = true,
  keyboard = false,
  edges = ALL_EDGES,
  style,
  children,
  ...rest
}: Props) {
  const content = (
    <View style={[styles.inner, padded && styles.padded, style]} {...rest}>
      {children}
    </View>
  )
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {content}
    </ScrollView>
  ) : (
    content
  )
  return (
    <SafeAreaView style={styles.safe} edges={edges}>
      {keyboard ? (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior="padding"
          keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 24}
        >
          {body}
        </KeyboardAvoidingView>
      ) : (
        body
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  inner: { flex: 1 },
  padded: { paddingHorizontal: spacing.lg, paddingVertical: spacing.lg },
})

export const cardStyle = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
}).card
