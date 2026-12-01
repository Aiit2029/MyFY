"use client"
import { createContext, useContext, type ReactNode } from "react"
import type { ShopLanguage } from "./preferences"
const Context = createContext<ShopLanguage>("en")
export const useShopLanguage = () => useContext(Context)
export function ShopLanguageProvider({ language, children }: { language: ShopLanguage; children: ReactNode }) {
  return <Context.Provider value={language}>{children}</Context.Provider>
}
