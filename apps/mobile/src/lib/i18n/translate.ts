import { hi } from "./hi.ts"

export const LANGUAGES = ["en", "hi"] as const
export type Language = (typeof LANGUAGES)[number]

export type TranslateParams = Record<string, string | number>

export function isLanguage(value: unknown): value is Language {
  return value === "en" || value === "hi"
}

/**
 * English copy is the key. A missing Hindi entry falls back to English, so new copy is never blank.
 * Master-data values (ward names, catalog labels) are never passed here: the server text stays as entered.
 */
export function translate(language: Language, text: string, params?: TranslateParams): string {
  const template = language === "hi" ? (hi[text] ?? text) : text
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = params[key]
    return value === undefined ? match : String(value)
  })
}
