import { Button, Notice } from "@/components/ui"
import { useVerifyEmailForm } from "@/features/auth/hooks/use-verify-email-form"
import { isCompleteOtpCode } from "@/features/auth/lib/otp"
import { AuthScreenShell } from "@/features/auth/ui/AuthScreenShell"
import { OtpField } from "@/features/auth/ui/OtpField"
import { useI18n } from "@/lib/i18n"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"

export default function VerifyAccountScreen() {
  const { t } = useI18n()
  const router = useRouter()
  const { email } = useLocalSearchParams<{ email?: string }>()
  const [code, setCode] = useState("")
  const form = useVerifyEmailForm()
  return (
    <AuthScreenShell
      title="Verify your email"
      caption={t("Enter the 6-digit code we sent to {target}.", { target: email || t("your email") })}
      footer={{ prompt: "Wrong email?", actionLabel: "Go back", onPress: () => router.back() }}
    >
      <OtpField value={code} onChange={setCode} disabled={form.loading || form.resending} />
      {form.error ? <Notice tone="danger" message={form.error} /> : null}
      <Button
        title="Verify"
        loading={form.loading}
        disabled={!form.isLoaded || form.resending || !isCompleteOtpCode(code)}
        onPress={() => void form.verifyCode(code)}
      />
      <Button
        title={
          form.cooldownSeconds > 0
            ? t("Send a new code in {seconds} s", { seconds: form.cooldownSeconds })
            : "Send a new code"
        }
        variant="ghost"
        loading={form.resending}
        disabled={!form.isLoaded || form.loading || form.cooldownSeconds > 0}
        onPress={() => void form.resendCode()}
      />
    </AuthScreenShell>
  )
}
