import localFont from "next/font/local"

export const geistSans = localFont({
  src: "../fonts/Geist-Variable.woff2",
  variable: "--font-sans",
  display: "swap",
  weight: "100 900",
})

export const geistMono = localFont({
  src: "../fonts/GeistMono-Variable.woff2",
  variable: "--font-mono",
  display: "swap",
  weight: "100 900",
})

export const notoSansDevanagari = localFont({
  src: "../fonts/NotoSansDevanagari-Regular.ttf",
  variable: "--font-devanagari",
  display: "swap",
  weight: "400 700",
})
