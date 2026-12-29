import * as Network from "expo-network"
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react"

/**
 * `online` is false only when the device reports no usable connection. A connected device can still fail to
 * reach the API; that is reported by the request itself.
 */
const NetworkContext = createContext<{ online: boolean }>({ online: true })

function isOnline(state: Network.NetworkState): boolean {
  return state.isConnected !== false && state.isInternetReachable !== false
}

export async function readOnline(): Promise<boolean> {
  try {
    return isOnline(await Network.getNetworkStateAsync())
  } catch {
    return true
  }
}

export function NetworkProvider({ children }: { children: ReactNode }) {
  const [online, setOnline] = useState(true)
  useEffect(() => {
    let cancelled = false
    void readOnline().then((value) => {
      if (!cancelled) setOnline(value)
    })
    const subscription = Network.addNetworkStateListener((state) => setOnline(isOnline(state)))
    return () => {
      cancelled = true
      subscription.remove()
    }
  }, [])
  const value = useMemo(() => ({ online }), [online])
  return <NetworkContext.Provider value={value}>{children}</NetworkContext.Provider>
}

export function useOnline(): boolean {
  return useContext(NetworkContext).online
}
