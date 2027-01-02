import { Button, Notice, PasswordInput, TextField } from "@/components/ui"
import { useGoogleAuth } from "@/features/auth/hooks/use-google-auth"
import { useSignInForm } from "@/features/auth/hooks/use-sign-in-form"
import { GOOGLE_CANCELLED_MESSAGE } from "@/features/auth/lib/clerk-auth-copy"
import { isValidEmail, normalizeAuthEmail } from "@/features/auth/lib/clerk-errors"
import { AuthLink, AuthScreenShell } from "@/features/auth/ui/AuthScreenShell"
import { CodeStep } from "@/features/auth/ui/CodeStep"
import { GoogleSection } from "@/features/auth/ui/GoogleSection"
import { spacing } from "@/theme"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { StyleSheet, View } from "react-native"

export default function SignInScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ email?: string }>()
  const [email, setEmail] = useState(() => normalizeAuthEmail(params.email ?? ""))
  const [password, setPassword] = useState("")
  const [showErrors, setShowErrors] = useState(false)
  const form = useSignInForm()
  const google = useGoogleAuth()
  const busy = form.loading || form.resending || google.loading || google.resending
  const error = google.error ?? form.error

  if (google.step !== "idle") {
    return (
      <CodeStep
        newDevice={google.step === "device_trust"}
        flow={google}
        ready={form.isLoaded}
        error={google.error}
        onVerify={(code) => void google.submitCode(code)}
        onResend={() => void google.resendCode()}
        onBack={google.cancelCode}
      />
    )
  }
  if (form.step !== "credentials") {
    return (
      <CodeStep
        newDevice={form.step === "device_trust"}
        flow={form}
        ready={form.isLoaded}
        error={form.error}
        onVerify={(code) => void form.submitEmailCode(code)}
        onResend={() => void form.resendEmailCode()}
        onBack={form.backToCredentials}
      />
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
      {error ? <Notice tone={error === GOOGLE_CANCELLED_MESSAGE ? "neutral" : "danger"} message={error} /> : null}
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
