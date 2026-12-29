import { Button, Notice, PasswordInput, TextField } from "@/components/ui"
import { useForgotPasswordForm } from "@/features/auth/hooks/use-forgot-password-form"
import { isCompleteOtpCode } from "@/features/auth/lib/otp"
import { AuthScreenShell } from "@/features/auth/ui/AuthScreenShell"
import { OtpField } from "@/features/auth/ui/OtpField"
import { PasswordStrength } from "@/features/auth/ui/PasswordStrength"
import { useI18n } from "@/lib/i18n"
import { useRouter } from "expo-router"
import { useState } from "react"

export default function ForgotPasswordScreen() {
  const { t } = useI18n()
  const router = useRouter()
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const [password, setPassword] = useState("")
  const form = useForgotPasswordForm()
  const busy = form.loading || form.resending
  const toSignIn = () => router.replace("/(auth)/sign-in")

  if (form.step === "success") {
    return (
      <AuthScreenShell title="Password changed" caption="Sign in with your new password.">
        <Button title="Sign in" onPress={toSignIn} />
      </AuthScreenShell>
    )
  }

  if (form.step === "request") {
    return (
      <AuthScreenShell
        title="Forgot password"
        caption="Enter your email. We will send you a code to set a new password."
        footer={{ actionLabel: "Back to sign in", onPress: toSignIn }}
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
        />
        {form.error ? <Notice tone="danger" message={form.error} /> : null}
        <Button
          title="Send code"
          loading={form.loading}
          disabled={!form.isLoaded}
          onPress={() => void form.requestCode(email)}
        />
      </AuthScreenShell>
    )
  }

  return (
    <AuthScreenShell
      title="Set a new password"
      caption={t("Enter the 6-digit code we sent to {target}.", { target: form.emailUsed })}
      footer={{ actionLabel: "Use a different email", onPress: form.backToRequest }}
    >
      <OtpField value={code} onChange={setCode} disabled={busy} />
      <PasswordInput
        label="New password"
        required
        value={password}
        onChangeText={setPassword}
        textContentType="newPassword"
        autoComplete="new-password"
        editable={!busy}
      />
      <PasswordStrength password={password} />
      {form.error ? <Notice tone="danger" message={form.error} /> : null}
      <Button
        title="Change password"
        loading={form.loading}
        disabled={!form.isLoaded || form.resending || !isCompleteOtpCode(code)}
        onPress={() => void form.resetPassword(code, password)}
      />
      <Button
        title="Send a new code"
        variant="ghost"
        loading={form.resending}
        disabled={!form.isLoaded || form.loading}
        onPress={() => void form.resendCode()}
      />
    </AuthScreenShell>
  )
}
