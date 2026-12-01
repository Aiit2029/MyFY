import type { Design } from "../../site-studio/design"
import type { Site } from "../../site-studio/sites"
import defaults from "./defaults.json"

export type { Command, Design } from "../../site-studio/design"
export type { Site, SiteDescriptor } from "../../site-studio/sites"
export const sites = ["north", "craft"] as const
export const locales = ["en", "zh", "de"] as const
export const sections = ["hero", "categories", "collection", "guide"] as const
export const markets = ["us", "de", "cn"] as const
export const limits = { title: 120, description: 600, cta: 64, collectionTitle: 120 } as const
export type Locale = typeof locales[number]
export type Market = typeof markets[number]
export type Tab = "design" | "products" | "orders"
export type Section = typeof sections[number]
export type PreviewTarget = { origin: string; src: string }
export const languageNames: Record<Locale, string> = { en: "English", zh: "中文", de: "Deutsch" }

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function chooseSite(search: string, memory: string | null): Site | null {
  const values = new URLSearchParams(search).getAll("site")
  const candidate = !values.length ? memory : values.length === 1 ? values[0] : null
  return candidate === "north" || candidate === "craft" ? candidate : null
}

export function currentTab(search: string): Tab {
  const value = new URLSearchParams(search).get("tab")
  return value === "orders" || value === "design" ? value : "products"
}

export const managementPath = (site: Site, tab: "products" | "orders") => `/site-studio?${new URLSearchParams({ site, tab })}`
export const designPath = (site: Site, from: "products" | "orders" = "products") => `/site-studio/design?${new URLSearchParams({ site, from })}`

export function template(site: Site): Design {
  return structuredClone(defaults[site]) as Design
}

type Preference = "site" | "language" | `content-${Site}`
export function savedPreference(key: Preference): string | null {
  try { return window.localStorage.getItem(`myfy.site-studio.${key}`) } catch { return null }
}

export function remember(key: Preference, value: string): void {
  try { window.localStorage.setItem(`myfy.site-studio.${key}`, value) } catch { return }
}

export function interfaceLocale(language?: string): Locale {
  const code = (savedPreference("language") || language || "en").toLowerCase()
  return code.startsWith("zh") ? "zh" : code.startsWith("de") ? "de" : "en"
}

const exactly = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  record(value) && Object.keys(value).length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(value, key))
const plainText = (value: unknown, max: number) => typeof value === "string" && !!value.trim() && value.length <= max && !/[<>\x00-\x1f\x7f-\x9f]/.test(value)
const hrefPattern = /^\/(?:store|about|contact|faq|search|account|cart|shipping|returns|warranty|payment-method|privacy|terms|(?:products|collections)\/[a-z0-9][a-z0-9_-]*|categories\/[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*)?$/
const validHref = (value: unknown) => typeof value === "string" && value.length <= 512 && hrefPattern.test(value)
const rasterPath = /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.(?:jpe?g|png|webp|avif)$/i

function plausibleImage(value: unknown, site: Site): boolean {
  if (value === "") return true
  if (typeof value !== "string" || value.length > 2048) return false
  const prefix = `/themes/forlz-${site}/`
  if (value.startsWith(prefix)) return rasterPath.test(value.slice(prefix.length))
  try {
    const url = new URL(value)
    return url.protocol === "https:" && value === `${url.origin}${url.pathname}` && rasterPath.test(url.pathname.slice(1))
  } catch { return false }
}

export type Issue = { field: "design" | "heroImage" | "heroHref" | "accent" | "sections" | "navigation" | keyof typeof limits; locale?: Locale; index?: number }

export function designIssue(value: unknown, site: Site): Issue | null {
  if (!exactly(value, ["copy", "heroImage", "heroHref", "accent", "sections", "navigation"]) || !exactly(value.copy, locales)) return { field: "design" }
  for (const locale of locales) {
    const copy = value.copy[locale]
    if (!exactly(copy, Object.keys(limits))) return { field: "design", locale }
    for (const field of Object.keys(limits) as (keyof typeof limits)[]) {
      if (!plainText(copy[field], limits[field])) return { field, locale }
    }
  }
  if (!plausibleImage(value.heroImage, site)) return { field: "heroImage" }
  if (!validHref(value.heroHref)) return { field: "heroHref" }
  if (typeof value.accent !== "string" || !/^#[0-9a-f]{6}$/i.test(value.accent)) return { field: "accent" }
  if (!Array.isArray(value.sections) || value.sections.length < 1 || value.sections.length > 4 || new Set(value.sections).size !== value.sections.length || !value.sections.every(section => sections.includes(section))) return { field: "sections" }
  if (!Array.isArray(value.navigation) || value.navigation.length > 8) return { field: "navigation" }
  for (const [index, item] of value.navigation.entries()) {
    if (!exactly(item, ["href", "labels"]) || !validHref(item.href) || !exactly(item.labels, locales)) return { field: "navigation", index }
    for (const locale of locales) if (!plainText(item.labels[locale], 64)) return { field: "navigation", index, locale }
  }
  return null
}

function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered)
  return record(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value
}

export const equalDesign = (left: Design | null, right: Design | null) => JSON.stringify(ordered(left)) === JSON.stringify(ordered(right))

export function safeOrigin(raw: unknown): string | null {
  if (typeof raw !== "string" || /[\s*\\]/.test(raw)) return null
  try {
    const url = new URL(raw)
    if (raw !== url.origin && raw !== `${url.origin}/`) return null
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    return url.protocol === "https:" || (local && url.protocol === "http:") ? url.origin : null
  } catch { return null }
}

export function previewTarget(raw: string | null, market: Market, locale: Locale, adminOrigin: string): PreviewTarget | null {
  const origin = safeOrigin(raw)
  return origin && origin !== adminOrigin ? { origin, src: `${origin}/${market}/studio-preview?lang=${locale}` } : null
}

export function readyFromFrame(event: Pick<MessageEvent, "source" | "origin" | "data">, origin: string, frame: Window | null, site: Site): boolean {
  return !!frame && event.source === frame && event.origin === origin && record(event.data) && event.data.type === "myfy.studio.ready" && event.data.site === site
}
