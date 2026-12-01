import "server-only"
import { cookies, headers } from "next/headers"
import { getTheme } from "@themes"
import { chooseLanguage, languageCookie, type ShopLanguage } from "./preferences"

export async function getShopLanguage(countryCode?: string): Promise<ShopLanguage> {
  const [jar, incoming] = await Promise.all([cookies(), headers()])
  return chooseLanguage(jar.get(languageCookie(getTheme().id))?.value, countryCode ?? incoming.get("x-myfy-country"))
}
