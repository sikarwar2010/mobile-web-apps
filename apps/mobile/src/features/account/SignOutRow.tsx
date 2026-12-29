import { ConfirmSheet, ListRow } from "@/components/ui"
import { useAppSession } from "@/features/auth/session/AppSessionProvider"
import { useSync } from "@/features/surveys/offline/SyncProvider"
import { useI18n } from "@/lib/i18n"
import { useState } from "react"

/** Unsent work stays on the phone under this account, so the surveyor is told before leaving it there. */
export function SignOutRow() {
  const { t } = useI18n()
  const { signOut } = useAppSession()
  const { pendingIds } = useSync()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <ListRow title="Sign out" translateTitle danger icon="logout" onPress={() => setOpen(true)} />
      <ConfirmSheet
        visible={open}
        title="Sign out?"
        message={
          pendingIds.length > 0
            ? t(
                "Surveys not synced: {count}. They stay on this phone and are sent only after you sign in here again with this account.",
                { count: pendingIds.length }
              )
            : "You need your password or Google account to sign in again."
        }
        confirmLabel="Sign out"
        destructive
        busy={busy}
        error={error}
        onClose={() => setOpen(false)}
        onConfirm={() => {
          setBusy(true)
          setError(null)
          signOut().catch(() => {
            setBusy(false)
            setError("Could not sign out. Check your connection and try again.")
          })
        }}
      />
    </>
  )
}
