import { createContext, useContext, useEffect, useRef, type ReactNode, type RefObject } from "react"
import { View } from "react-native"

type Anchors = Map<string, RefObject<View | null>>

const AnchorContext = createContext<Anchors | null>(null)

export const FieldAnchorProvider = AnchorContext.Provider

/** Marks where a field sits, so a blocked step can scroll to the first field that needs attention. */
export function FieldAnchor({ name, children }: { name: string; children: ReactNode }) {
  const anchors = useContext(AnchorContext)
  const ref = useRef<View>(null)
  useEffect(() => {
    if (!anchors) return
    anchors.set(name, ref)
    return () => {
      if (anchors.get(name) === ref) anchors.delete(name)
    }
  }, [anchors, name])
  return (
    <View ref={ref} collapsable={false}>
      {children}
    </View>
  )
}

export type { Anchors }
