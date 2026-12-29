import { Pill, TextField, type StatusTone } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { spacing } from "@/theme"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { StyleSheet, View, type TextInputProps } from "react-native"
import { FIELD_BUCKET_LABELS, type FieldBucket } from "../lib/lifecycle"

const BUCKET_TONE: Record<FieldBucket, StatusTone> = {
  draft: "neutral",
  pendingQc: "progress",
  needsCorrection: "danger",
  approved: "success",
}

export function StatusBadge({ bucket }: { bucket: FieldBucket }) {
  const { t } = useI18n()
  return <Pill label={t(FIELD_BUCKET_LABELS[bucket])} tone={BUCKET_TONE[bucket]} />
}

/** Vertical rhythm for the fields of one form section. */
export function FieldStack({ children }: { children: ReactNode }) {
  return <View style={styles.stack}>{children}</View>
}

type BoundTextProps = Omit<TextInputProps, "value" | "onChangeText"> & {
  label: string
  value: string | null
  onCommit: (text: string) => void
  /** Cleans typed or pasted text before it is shown and saved. */
  format?: (text: string) => string
  error?: string
  helper?: string
  required?: boolean
}

/**
 * Keeps the typed text locally so an in-flight save or an invalid intermediate value
 * (empty required field, partial number) never overwrites what the surveyor is typing.
 */
export function BoundTextField({ value, onCommit, format, onFocus, onBlur, ...rest }: BoundTextProps) {
  const [text, setText] = useState(value ?? "")
  const focusedRef = useRef(false)
  useEffect(() => {
    if (!focusedRef.current) setText(value ?? "")
  }, [value])
  return (
    <TextField
      {...rest}
      value={text}
      onFocus={(event) => {
        focusedRef.current = true
        onFocus?.(event)
      }}
      onBlur={(event) => {
        focusedRef.current = false
        onBlur?.(event)
      }}
      onChangeText={(typed) => {
        const next = format ? format(typed) : typed
        setText(next)
        onCommit(next)
      }}
    />
  )
}

export function BoundWholeNumberField({
  value,
  onCommit,
  error,
  ...rest
}: Omit<BoundTextProps, "value" | "onCommit" | "keyboardType"> & {
  value: number | null
  onCommit: (next: number | null) => void
}) {
  const [invalid, setInvalid] = useState<string | undefined>()
  return (
    <BoundTextField
      {...rest}
      value={value === null ? null : String(value)}
      keyboardType="number-pad"
      error={invalid ?? error}
      onCommit={(text) => {
        const trimmed = text.trim()
        const parsed = Number(trimmed)
        if (trimmed !== "" && (!Number.isInteger(parsed) || parsed < 0)) {
          setInvalid("Enter a whole number")
          return
        }
        setInvalid(undefined)
        onCommit(trimmed === "" ? null : parsed)
      }}
    />
  )
}

const styles = StyleSheet.create({ stack: { gap: spacing.lg } })
