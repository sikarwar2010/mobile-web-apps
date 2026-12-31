"use client"

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react"
import { LANGUAGES, translate, type Language } from "./messages"

const STORAGE_KEY = "app-language:v1"
const listeners = new Set<() => void>()

function emitLanguageChange() {
  for (const listener of listeners) listener()
}

function subscribeLanguage(listener: () => void) {
  listeners.add(listener)
  window.addEventListener("storage", listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", listener)
  }
}

function readLanguage(): Language {
  const stored = window.localStorage.getItem(STORAGE_KEY)
  return stored === "hi" ? "hi" : "en"
}

function getServerLanguage(): Language {
  return "en"
}

type I18nContextValue = {
  language: Language
  setLanguage: (language: Language) => void
  t: (key: string) => string
}

const I18nContext = createContext<I18nContextValue>({
  language: "en",
  setLanguage: () => undefined,
  t: (key) => key,
})

export function I18nProvider({ children }: { children: ReactNode }) {
  const language = useSyncExternalStore(subscribeLanguage, readLanguage, getServerLanguage)

  const setLanguage = useCallback((next: Language) => {
    window.localStorage.setItem(STORAGE_KEY, next)
    document.documentElement.lang = next === "hi" ? "hi" : "en"
    emitLanguageChange()
  }, [])

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      setLanguage,
      t: (key) => translate(language, key),
    }),
    [language, setLanguage]
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  return useContext(I18nContext)
}

export function LanguageSwitcher() {
  const { language, setLanguage, t } = useI18n()
  return (
    <label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
      <span className="sr-only">{t("Language")}</span>
      <select
        className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
        value={language}
        onChange={(event) => setLanguage(event.target.value === "hi" ? "hi" : "en")}
        aria-label={t("Language")}
      >
        {LANGUAGES.map((code) => (
          <option key={code} value={code}>
            {code === "hi" ? "हिन्दी" : "English"}
          </option>
        ))}
      </select>
    </label>
  )
}
