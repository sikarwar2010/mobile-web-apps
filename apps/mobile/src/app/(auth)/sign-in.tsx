import { Button, Notice, PasswordInput, TextField } from "@/components/ui"
import { useGoogleAuth } from "@/features/auth/hooks/use-google-auth"
import { useSignInForm } from "@/features/auth/hooks/use-sign-in-form"
import { isValidEmail, normalizeAuthEmail } from "@/features/auth/lib/clerk-errors"
import { isCompleteOtpCode } from "@/features/auth/lib/otp"
import { AuthLink, AuthScreenShell } from "@/features/auth/ui/AuthScreenShell"
import { GoogleSection } from "@/features/auth/ui/GoogleSection"
import { OtpField } from "@/features/auth/ui/OtpField"
import { useI18n } from "@/lib/i18n"
import { spacing } from "@/theme"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { StyleSheet, View } from "react-native"

export default function SignInScreen() {
  const { t } = useI18n()
  const router = useRouter()
  const params = useLocalSearchParams<{ email?: string }>()
  const [email, setEmail] = useState(() => normalizeAuthEmail(params.email ?? ""))
  const [password, setPassword] = useState("")
  const [code, setCode] = useState("")
  const [showErrors, setShowErrors] = useState(false)
  const form = useSignInForm()
  const google = useGoogleAuth()
  const busy = form.loading || form.resending || google.loading || google.resending
  const error = google.error ?? form.error

  const googleCode = google.step === "device_trust"
  if (googleCode || form.step !== "credentials") {
    const active = googleCode ? google : form
    const deviceTrust = googleCode || form.step === "device_trust"
    const sentTo = active.trustChannel === "phone_code" ? t("your phone") : active.emailUsed || t("your email")
    const verify = () => {
      google.setError(null)
      void (googleCode ? google.submitDeviceTrustCode(code) : form.submitEmailCode(code))
    }
    return (
      <AuthScreenShell
        title={deviceTrust ? "Verify this phone" : "Verify sign-in"}
        caption={t("Enter the 6-digit code we sent to {target}.", { target: sentTo })}
        footer={{
          actionLabel: "Back to sign in",
          onPress: () => {
            setCode("")
            if (googleCode) google.cancelDeviceTrust()
            else form.backToCredentials()
          },
        }}
      >
        <OtpField value={code} onChange={setCode} disabled={busy} />
        {error ? <Notice tone="danger" message={error} /> : null}
        <Button
          title="Verify"
          loading={active.loading}
          disabled={!form.isLoaded || active.resending || !isCompleteOtpCode(code)}
          onPress={verify}
        />
        <Button
          title={
            active.cooldownSeconds > 0
              ? t("Send a new code in {seconds} s", { seconds: active.cooldownSeconds })
              : "Send a new code"
          }
          variant="ghost"
          loading={active.resending}
          disabled={!form.isLoaded || active.loading || active.cooldownSeconds > 0}
          onPress={() => void (googleCode ? google.resendDeviceTrustCode() : form.resendEmailCode())}
        />
      </AuthScreenShell>
    )
  }

  const emailError = !email.trim() ? "Required" : !isValidEmail(email) ? "Enter a valid email address." : undefined
  const submit = () => {
    setShowErrors(true)
    google.setError(null)
    if (emailError || !password) return
    void form.submit(email, password)
  }
  return (
    <AuthScreenShell
      title="Sign in"
      caption="Property survey for municipal field teams"
      footer={{
        prompt: "No account yet?",
        actionLabel: "Create account",
        onPress: () => router.push("/(auth)/sign-up"),
      }}
    >
      <TextField
        label="Email"
        required
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        textContentType="emailAddress"
        autoComplete="email"
        editable={!busy}
        error={showErrors ? emailError : undefined}
      />
      <View>
        <PasswordInput
          label="Password"
          required
          value={password}
          onChangeText={setPassword}
          textContentType="password"
          autoComplete="password"
          editable={!busy}
          returnKeyType="go"
          onSubmitEditing={submit}
          error={showErrors && !password ? "Required" : undefined}
        />
        <View style={styles.forgot}>
          <AuthLink label="Forgot password?" disabled={busy} onPress={() => router.push("/(auth)/forgot-password")} />
        </View>
      </View>
      {error ? <Notice tone="danger" message={error} /> : null}
      <Button title="Sign in" loading={form.loading} disabled={!form.isLoaded || google.loading} onPress={submit} />
      <GoogleSection
        loading={google.loading}
        disabled={!form.isLoaded || form.loading}
        onPress={() => {
          form.setError(null)
          void google.signInWithGoogle()
        }}
      />
    </AuthScreenShell>
  )
}

const styles = StyleSheet.create({ forgot: { alignItems: "flex-end", marginBottom: -spacing.md } })
