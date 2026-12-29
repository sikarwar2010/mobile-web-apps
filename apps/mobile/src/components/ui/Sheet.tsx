import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing } from "@/theme"
import type { ReactNode } from "react"
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { IconButton } from "./AppHeader"
import { Button } from "./Button"
import { Text } from "./Text"

type SheetProps = {
  visible: boolean
  title: string
  onClose: () => void
  /** Off when the content brings its own virtualized list. */
  scroll?: boolean
  footer?: ReactNode
  children: ReactNode
}

export function Sheet({ visible, title, onClose, scroll = true, footer, children }: SheetProps) {
  const { t } = useI18n()
  const insets = useSafeAreaInsets()
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <KeyboardAvoidingView style={styles.host} behavior="padding">
        <Pressable
          accessibilityLabel={t("Close")}
          accessibilityRole="button"
          style={styles.dismiss}
          onPress={onClose}
        />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]} accessibilityViewIsModal>
          <View style={styles.header}>
            <Text variant="heading" style={styles.title} accessibilityRole="header">
              {t(title)}
            </Text>
            <IconButton icon="close" label="Close" color={colors.textSecondary} onPress={onClose} />
          </View>
          {scroll ? (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
              {children}
            </ScrollView>
          ) : (
            children
          )}
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

/** Confirmation for actions with consequences. The confirm label is always the verb being confirmed. */
export function ConfirmSheet({
  visible,
  title,
  message,
  confirmLabel,
  destructive,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  visible: boolean
  title: string
  message: string
  confirmLabel: string
  destructive?: boolean
  busy?: boolean
  error?: string | null
  onConfirm: () => void
  onClose: () => void
}) {
  const { t } = useI18n()
  return (
    <Sheet visible={visible} title={title} onClose={busy ? () => undefined : onClose}>
      <Text variant="body" tone="secondary">
        {t(message)}
      </Text>
      {error ? (
        <Text variant="body" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Button title={confirmLabel} variant={destructive ? "danger" : "primary"} loading={busy} onPress={onConfirm} />
      <Button title="Cancel" variant="secondary" disabled={busy} onPress={onClose} />
    </Sheet>
  )
}

const styles = StyleSheet.create({
  host: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.overlay },
  dismiss: { flex: 1, minHeight: 48 },
  sheet: {
    maxHeight: "88%",
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: colors.surface,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: spacing.lg,
    paddingRight: spacing.xs,
    paddingTop: spacing.sm,
  },
  title: { flex: 1 },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.sm, gap: spacing.md },
  footer: {
    flexDirection: "row",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
})
