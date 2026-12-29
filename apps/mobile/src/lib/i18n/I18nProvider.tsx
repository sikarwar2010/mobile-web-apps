import AsyncStorage from "@react-native-async-storage/async-storage"
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { isLanguage, translate, type Language, type TranslateParams } from "./translate"

const STORAGE_KEY = "app-language:v1"

type I18nValue = {
  language: Language
  setLanguage: (language: Language) => void
  t: (text: string, params?: TranslateParams) => string
}

const I18nContext = createContext<I18nValue>({
  language: "en",
  setLanguage: () => undefined,
  t: (text, params) => translate("en", text, params),
})

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>("en")

  useEffect(() => {
    let cancelled = false
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (!cancelled && isLanguage(stored)) setLanguageState(stored)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next)
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => undefined)
  }, [])

  const value = useMemo<I18nValue>(
    () => ({ language, setLanguage, t: (text, params) => translate(language, text, params) }),
    [language, setLanguage]
  )
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  return useContext(I18nContext)
}
