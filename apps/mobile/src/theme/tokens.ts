export const colors = {
  background: "#F5F7FA",
  surface: "#FFFFFF",
  surfaceMuted: "#F0F3F8",
  border: "#D8E0EA",
  /** Input outlines need 3:1 against the surface. */
  borderStrong: "#8A97A8",
  text: "#0F172A",
  /** Slate, darkened from #64748B so captions keep 4.5:1 on the page background. */
  textSecondary: "#526175",
  textDisabled: "#8A97A8",
  textInverse: "#FFFFFF",
  /** SDV navy — logo primary / municipal blue */
  primary: "#002366",
  primaryPressed: "#001A4D",
  primaryMuted: "#E8EEF8",
  /** SDV red — logo accent */
  accent: "#C01D1A",
  /** Links, focus rings and selected controls. */
  action: "#2563EB",
  actionMuted: "#E6EEFD",
  danger: "#C81E1E",
  dangerPressed: "#9B1C1C",
  dangerMuted: "#FEE2E2",
  success: "#15803D",
  successMuted: "#DCFCE7",
  warning: "#A34A07",
  warningMuted: "#FFF4CC",
  overlay: "rgba(15, 23, 42, 0.4)",
  onPrimaryMuted: "rgba(255, 255, 255, 0.86)",
  onPrimaryTrack: "rgba(255, 255, 255, 0.24)",
} as const

/** 4 / 8 / 12 / 16 / 20 / 24 / 32 scale for field-operator layouts */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  /** 20 — between md and xl for compact survey chrome */
  lgPlus: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
} as const

export const radius = {
  sm: 6,
  md: 10,
  lg: 12,
  xl: 16,
  full: 999,
} as const

export const elevation = {
  none: 0,
  low: 2,
  mid: 4,
  high: 8,
} as const

export const animation = {
  fast: 150,
  normal: 200,
  slow: 300,
} as const

/** Minimum comfortable one-handed touch target (pt). */
export const touchTarget = 48

export const typography = {
  title: {
    fontSize: 24,
    fontWeight: "700" as const,
    lineHeight: 32,
    letterSpacing: -0.3,
  },
  heading: {
    fontSize: 18,
    fontWeight: "600" as const,
    lineHeight: 24,
  },
  body: {
    fontSize: 16,
    fontWeight: "400" as const,
    lineHeight: 24,
  },
  bodyStrong: {
    fontSize: 16,
    fontWeight: "600" as const,
    lineHeight: 24,
  },
  caption: {
    fontSize: 13,
    fontWeight: "400" as const,
    lineHeight: 18,
  },
  label: {
    fontSize: 14,
    fontWeight: "500" as const,
    lineHeight: 20,
  },
} as const
