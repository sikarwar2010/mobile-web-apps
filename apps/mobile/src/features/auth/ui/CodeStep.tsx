import { Button, Notice } from "@/components/ui"
import { isCompleteOtpCode } from "@/features/auth/lib/otp"
import type { ClientTrustChannel } from "@/features/auth/lib/sign-in-factors"
import { useI18n } from "@/lib/i18n"
import { useState } from "react"
import { AuthScreenShell } from "./AuthScreenShell"
import { OtpField } from "./OtpField"

/** Second step of a sign-in: the code Clerk sent for a new phone or for two-step verification. */
export function CodeStep({
  newDevice,
  flow,
  ready,
  error,
  onVerify,
  onResend,
  onBack,
}: {
  newDevice: boolean
  flow: {
    trustChannel: ClientTrustChannel
    emailUsed: string
    loading: boolean
    resending: boolean
    cooldownSeconds: number
  }
  ready: boolean
  error: string | null
  onVerify: (code: string) => void
  onResend: () => void
  onBack: () => void
}) {
  const { t } = useI18n()
  const [code, setCode] = useState("")
  const sentTo = flow.trustChannel === "phone_code" ? t("your phone") : flow.emailUsed || t("your email")
  return (
    <AuthScreenShell
      title={newDevice ? "Verify this phone" : "Verify sign-in"}
      caption={t("Enter the 6-digit code we sent to {target}.", { target: sentTo })}
      footer={{ actionLabel: "Back to sign in", onPress: onBack }}
    >
      <OtpField value={code} onChange={setCode} disabled={flow.loading || flow.resending} />
      {error ? <Notice tone="danger" message={error} /> : null}
      <Button
        title="Verify"
        loading={flow.loading}
        disabled={!ready || flow.resending || !isCompleteOtpCode(code)}
        onPress={() => onVerify(code)}
      />
      <Button
        title={
          flow.cooldownSeconds > 0
            ? t("Send a new code in {seconds} s", { seconds: flow.cooldownSeconds })
            : "Send a new code"
        }
        variant="ghost"
        loading={flow.resending}
        disabled={!ready || flow.loading || flow.cooldownSeconds > 0}
        onPress={onResend}
      />
    </AuthScreenShell>
  )
}
