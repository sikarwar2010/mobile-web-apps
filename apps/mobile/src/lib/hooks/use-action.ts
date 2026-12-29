import { getApiErrorMessage } from "@/services/api/client"
import { useCallback, useRef, useState } from "react"

/** Runs one save at a time and keeps the message to show when it fails. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const active = useRef(false)
  const run = useCallback(async (action: () => Promise<unknown>, done?: () => void) => {
    if (active.current) return
    active.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      done?.()
    } catch (e) {
      setError(getApiErrorMessage(e, "This was not saved. Try again."))
    } finally {
      active.current = false
      setBusy(false)
    }
  }, [])
  const clearError = useCallback(() => setError(null), [])
  return { busy, error, run, clearError }
}
