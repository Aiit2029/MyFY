export type Site = "north" | "craft"
export type Locale = "en" | "zh" | "de"
export type Section = "hero" | "categories" | "collection" | "guide"
type Copy = { title: string; description: string; cta: string; collectionTitle: string }
export type Design = {
  copy: Record<Locale, Copy>
  heroImage: string
  heroHref: string
  accent: string
  sections: Section[]
  navigation: { href: string; labels: Record<Locale, string> }[]
}

export function studioSite(themeId: string): Site | null {
  if (themeId === "forlz-north") return "north"
  if (themeId === "forlz-craft") return "craft"
  return null
}

const locales = ["en", "zh", "de"] as const
const sections: Section[] = ["hero", "categories", "collection", "guide"]
export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "zh" || value === "de"
}

export function hasKeys<Key extends string>(value: unknown, keys: readonly Key[]): value is Record<Key, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}

function localized(value: unknown, check: (entry: unknown) => boolean) {
  return hasKeys(value, locales) && locales.every(locale => check(value[locale]))
}

function text(value: unknown, limit: number) {
  return typeof value === "string" && value.length <= limit && !!value.trim() && !/[<>\x00-\x1f\x7f-\x9f]/.test(value)
}

const route = /^\/(?:store|about|contact|faq|search|account|cart|shipping|returns|warranty|payment-method|privacy|terms|(?:products|collections)\/[a-z0-9][a-z0-9_-]*|categories\/[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*)?$/
function href(value: unknown) {
  return typeof value === "string" && value.length <= 512 && route.test(value)
}

const rasterPath = /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.(?:jpe?g|png|webp|avif)$/i
export function publicMediaBase(value?: string | null): string | null {
  if (!value || /[\\%\s?#@]/.test(value)) return null
  try {
    const base = new URL(value)
    if (base.protocol !== "https:" || (value !== base.origin && value !== `${base.origin}${base.pathname}`)) return null
    return `${base.origin}${base.pathname.replace(/\/$/, "")}`
  } catch { return null }
}

function image(value: unknown, site: Site, mediaBase?: string | null) {
  if (typeof value !== "string" || value.length > 2048) return false
  if (value === "") return true
  const prefix = `/themes/forlz-${site}/`
  if (value.startsWith(prefix)) return rasterPath.test(value.slice(prefix.length))
  const cdn = publicMediaBase(mediaBase)
  return cdn !== null && value.startsWith(`${cdn}/`) && rasterPath.test(value.slice(cdn.length + 1))
}

export function isDesign(value: unknown, site: Site, mediaBase?: string | null): value is Design {
  if (!hasKeys(value, ["copy", "heroImage", "heroHref", "accent", "sections", "navigation"])) return false
  const blocks = value.sections
  const links = value.navigation
  return localized(value.copy, words => hasKeys(words, ["title", "description", "cta", "collectionTitle"]) &&
      text(words.title, 120) && text(words.description, 600) && text(words.cta, 64) && text(words.collectionTitle, 120)) &&
    image(value.heroImage, site, mediaBase) && href(value.heroHref) &&
    typeof value.accent === "string" && /^#[0-9a-f]{6}$/i.test(value.accent) &&
    Array.isArray(blocks) && blocks.length >= 1 && blocks.length <= sections.length &&
    Object.keys(blocks).length === blocks.length && blocks.every(block => sections.includes(block)) && new Set(blocks).size === blocks.length &&
    Array.isArray(links) && links.length <= 8 && Object.keys(links).length === links.length && links.every(link =>
      hasKeys(link, ["href", "labels"]) && href(link.href) && localized(link.labels, label => text(label, 64)))
}
