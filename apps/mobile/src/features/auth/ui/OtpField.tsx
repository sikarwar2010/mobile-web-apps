import { TextField } from "@/components/ui"
import { normalizeOtpDigits } from "@/features/auth/lib/otp"
import { StyleSheet } from "react-native"

/** One field for the whole code, so paste, SMS autofill, backspace and screen readers work as usual. */
export function OtpField({
  value,
  onChange,
  disabled,
}: {
  value: string
  onChange: (code: string) => void
  disabled?: boolean
}) {
  return (
    <TextField
      label="Verification code"
      required
      helper="6 digits"
      value={value}
      onChangeText={(text) => onChange(normalizeOtpDigits(text))}
      keyboardType="number-pad"
      textContentType="oneTimeCode"
      autoComplete="one-time-code"
      autoFocus
      editable={!disabled}
      style={styles.input}
    />
  )
}

const styles = StyleSheet.create({ input: { fontSize: 22, letterSpacing: 8, fontWeight: "600" } })
