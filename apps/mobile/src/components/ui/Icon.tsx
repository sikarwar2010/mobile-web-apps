import { colors } from "@/theme"
import MaterialIcons from "@expo/vector-icons/MaterialIcons"
import type { ComponentProps } from "react"

export type IconName = ComponentProps<typeof MaterialIcons>["name"]

type Props = { name: IconName; size?: number; color?: string }

/** One icon family for the whole app. Decorative: the pressable or text around it carries the label. */
export function Icon({ name, size = 22, color = colors.textSecondary }: Props) {
  return (
    <MaterialIcons
      name={name}
      size={size}
      color={color}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  )
}
