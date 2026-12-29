import { colors, typography } from "@/theme"
import { Platform, Text as RNText, type TextProps, type TextStyle } from "react-native"

type Variant = "title" | "heading" | "body" | "bodyStrong" | "caption" | "label"
export type TextTone = "default" | "secondary" | "inverse" | "danger" | "primary" | "action" | "success" | "warning"

type Props = TextProps & {
  variant?: Variant
  tone?: TextTone
}

const toneColor: Record<TextTone, string> = {
  default: colors.text,
  secondary: colors.textSecondary,
  inverse: colors.textInverse,
  danger: colors.danger,
  primary: colors.primary,
  action: colors.action,
  success: colors.success,
  warning: colors.warning,
}

const DEVANAGARI = /[\u0900-\u097F]/

export function Text({ variant = "body", tone = "default", style, children, ...rest }: Props) {
  const base = typography[variant] as TextStyle
  // Android can measure Hindi slightly too narrow and drop the last letter or word. A trailing space gives it room.
  const needsRoom = Platform.OS === "android" && typeof children === "string" && DEVANAGARI.test(children)
  return (
    <RNText {...rest} style={[{ color: toneColor[tone] }, base, style]}>
      {needsRoom ? `${children as string} ` : children}
    </RNText>
  )
}
