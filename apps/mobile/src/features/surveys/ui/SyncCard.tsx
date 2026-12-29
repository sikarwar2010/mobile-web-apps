import { Button, Notice } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { useOnline } from "@/lib/network/NetworkProvider"
import { useState } from "react"
import { useSync } from "../offline/SyncProvider"

/** One statement about unsent work, with "Sync now" when it can help. */
export function SyncCard({ showWhenSynced = false }: { showWhenSynced?: boolean }) {
  const { t } = useI18n()
  const online = useOnline()
  const { pendingIds, entries, syncingIds, syncAll } = useSync()
  const [busy, setBusy] = useState(false)
  const syncing = busy || syncingIds.size > 0
  const failed = Object.values(entries).filter((entry) => entry.issue).length
  if (pendingIds.length === 0) {
    return showWhenSynced ? <Notice tone="success" message="All your work is synced." /> : null
  }
  const run = () => {
    setBusy(true)
    syncAll(true)
      .catch(() => undefined)
      .finally(() => setBusy(false))
  }
  return (
    <Notice
      tone={failed > 0 ? "danger" : "warning"}
      title={t(pendingIds.length === 1 ? "1 survey waiting to sync" : "{count} surveys waiting to sync", {
        count: pendingIds.length,
      })}
      message={
        failed > 0
          ? "Some work was not accepted. Open the survey to see what to fix."
          : online
            ? "Your work is saved on this phone and is being sent."
            : "Your work is saved on this phone. It is sent when you are back online."
      }
    >
      {online ? (
        <Button title={syncing ? "Syncing" : "Sync now"} variant="secondary" loading={syncing} onPress={run} />
      ) : null}
    </Notice>
  )
}
