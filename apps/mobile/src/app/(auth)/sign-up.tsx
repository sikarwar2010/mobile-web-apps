import { Button, Notice, PasswordInput, TextField } from "@/components/ui"
import { useGoogleAuth } from "@/features/auth/hooks/use-google-auth"
import { useSignUpForm } from "@/features/auth/hooks/use-sign-up-form"
import { GOOGLE_CANCELLED_MESSAGE } from "@/features/auth/lib/clerk-auth-copy"
import { normalizeAuthEmail } from "@/features/auth/lib/clerk-errors"
import { setSignupRequestedRole } from "@/features/auth/lib/signup-intent"
import { AuthScreenShell } from "@/features/auth/ui/AuthScreenShell"
import { CodeStep } from "@/features/auth/ui/CodeStep"
import { GoogleSection } from "@/features/auth/ui/GoogleSection"
import { PasswordStrength } from "@/features/auth/ui/PasswordStrength"
import { RoleRequestPicker } from "@/features/auth/ui/RoleRequestPicker"
import type { RequestableRole } from "@/types/user"
import { useRouter } from "expo-router"
import { useState } from "react"

export default function SignUpScreen() {
  const router = useRouter()
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [role, setRole] = useState<RequestableRole | null>(null)
  const form = useSignUpForm()
  const google = useGoogleAuth()
  const busy = form.loading || google.loading
  const openSignIn = () => router.push({ pathname: "/(auth)/sign-in", params: { email: normalizeAuthEmail(email) } })

  const submit = async () => {
    google.setError(null)
    if (await form.signUpWithDetails(fullName, email, password, role, confirmPassword)) {
      router.push({ pathname: "/(auth)/verify", params: { email: normalizeAuthEmail(email) } })
    }
  }

  // Google recognised an existing account that needs a code first.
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

  return (
    <AuthScreenShell
      title="Create account"
      caption="An administrator approves your role before you can open surveys."
      footer={{
        prompt: "Already have an account?",
        actionLabel: "Sign in",
        onPress: () => router.replace("/(auth)/sign-in"),
      }}
    >
      <RoleRequestPicker value={role} onChange={setRole} disabled={busy} />
      <TextField
        label="Full name"
        required
        value={fullName}
        onChangeText={setFullName}
        autoCapitalize="words"
        textContentType="name"
        autoComplete="name"
        editable={!busy}
      />
      <TextField
        label="Email"
        required
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        textContentType="emailAddress"
        autoComplete="email"
        editable={!busy}
      />
      <PasswordInput
        label="Password"
        required
        value={password}
        onChangeText={setPassword}
        textContentType="newPassword"
        autoComplete="new-password"
        editable={!busy}
      />
      <PasswordStrength password={password} />
      <PasswordInput
        label="Confirm password"
        required
        value={confirmPassword}
        onChangeText={setConfirmPassword}
        textContentType="newPassword"
        autoComplete="new-password"
        editable={!busy}
      />
      {google.error || form.error ? (
        <Notice
          tone={google.error === GOOGLE_CANCELLED_MESSAGE ? "neutral" : "danger"}
          message={google.error ?? form.error ?? undefined}
          actionLabel={form.existingAccount && !google.error ? "Sign in" : undefined}
          onAction={openSignIn}
        />
      ) : null}
      <Button
        title="Create account"
        loading={form.loading}
        disabled={!form.isLoaded || google.loading}
        onPress={() => void submit()}
      />
      <GoogleSection
        loading={google.loading}
        disabled={!form.isLoaded || form.loading}
        onPress={() => {
          if (!role) {
            form.setError("Choose Surveyor or Supervisor before you continue with Google.")
            return
          }
          form.setError(null)
          setSignupRequestedRole(role)
          void google.signInWithGoogle()
        }}
      />
    </AuthScreenShell>
  )
}
