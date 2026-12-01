export type ShopLanguage = "en" | "zh" | "de"
export const languages = { en: "English", zh: "简体中文", de: "Deutsch" } as const
export const languageTags = { en: "en-US", zh: "zh-CN", de: "de-DE" } as const
export function isLanguage(value: unknown): value is ShopLanguage { return value === "en" || value === "zh" || value === "de" }
export function chooseLanguage(saved: string | null | undefined, country?: string | null): ShopLanguage {
  if (isLanguage(saved)) return saved
  return country === "cn" ? "zh" : country === "de" ? "de" : "en"
}
export const languageCookie = (theme: string) => `_myfy_lang_${theme}`
export function chosenCatalogLocale(language: ShopLanguage, available: { code: string }[]) {
  const codes = available.map(entry => entry.code).filter(code => typeof code === "string")
  return codes.find(code => code.toLowerCase() === languageTags[language].toLowerCase())
    ?? codes.find(code => code.toLowerCase() === language) ?? codes.find(code => code.toLowerCase().startsWith(`${language}-`)) ?? null
}
type RegionInput = { currency_code?: string | null; countries?: { iso_2?: string | null }[] | null }
export function marketOptions(regions: RegionInput[] | null | undefined) {
  const choices = new Map<string, string>()
  for (const region of regions ?? []) {
    const currency = region.currency_code?.toUpperCase()
    if (!currency || !/^[A-Z]{3}$/.test(currency)) continue
    for (const entry of region.countries ?? []) {
      const country = entry.iso_2?.toLowerCase()
      if (country && /^[a-z]{2}$/.test(country) && !choices.has(country)) choices.set(country, currency)
    }
  }
  return Array.from(choices, ([country, currency]) => ({ country, currency }))
}
export function safeMarketPath(value: string, currentCountry: string) {
  if (!/^[a-z]{2}$/.test(currentCountry) || !value.startsWith(`/${currentCountry}/`) || value.length > 1600 || /[\\\u0000-\u001f]|(?:^|\/)\.{1,2}(?:\/|$)/.test(value)) return ""
  const url = new URL(value, "https://shop.invalid")
  const path = url.pathname.slice(3)
  if (!/^\/(?:store|search|products\/[\w-]+|collections\/[\w-]+|categories\/[\w-]+|cart|about|shipping|returns|contact|faq|warranty|privacy|terms|payment-method)$/.test(path)) return ""
  const query = new URLSearchParams()
  for (const key of path === "/store" ? ["category", "price", "sortBy"] : path === "/search" ? ["q"] : []) {
    const original = url.searchParams.get(key)
    if (original && original.length <= 160) query.set(key, original)
  }
  return path + (query.size ? `?${query}` : "")
}
