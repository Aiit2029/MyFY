import fs from "node:fs"
import path from "node:path"

export type ShopTheme = {
  id: string; storeName: string; seoSiteName: string
  logo: { path: string; alt: string }
  colors: { background: string; foreground: string; primary: string; primaryForeground: string; accent: string; muted: string; border: string }
  font: { body: string; heading: string }
  hero: { title: string; subtitle: string; ctaLabel: string; ctaHref: string }
  nav: { label: string; href: string }[]
  footer: { columns: { title: string; links: { label: string; href: string }[] }[]; contactText: string; copyright: string }
  announcement?: string
}

const shared = { nav: [{ label: "Shop", href: "/store" }, { label: "Contact", href: "/contact" }], footer: { columns: [{ title: "Explore", links: [{ label: "Shop", href: "/store" }, { label: "Search", href: "/search" }] }, { title: "Help", links: [{ label: "Contact", href: "/contact" }, { label: "Privacy", href: "/privacy" }] }], contactText: "A synthetic TEST storefront for local verification.", copyright: "TEST demo storefront · No real purchases" } }
export const themes: Record<string, ShopTheme> = {
  "test-shop-a": { id: "test-shop-a", storeName: "TEST Shop A · Harbor Lamps (TEST)", seoSiteName: "TEST Shop A", logo: { path: "/themes/test-shop-a/logo.svg", alt: "TEST Shop A logo" }, colors: { background: "#eef5fb", foreground: "#102a43", primary: "#1769aa", primaryForeground: "#ffffff", accent: "#8ecae6", muted: "#d9eaf7", border: "#b8d4e8" }, font: { body: "system-ui, sans-serif", heading: "Georgia, serif" }, hero: { title: "Light your harbor", subtitle: "TEST lighting for calm, considered spaces.", ctaLabel: "Browse the TEST collection", ctaHref: "/store" }, ...shared },
  "test-shop-b": { id: "test-shop-b", storeName: "TEST Shop B · Copper Lights (TEST)", seoSiteName: "TEST Shop B", logo: { path: "/themes/test-shop-b/logo.svg", alt: "TEST Shop B logo" }, colors: { background: "#211b19", foreground: "#fff1e6", primary: "#c66b32", primaryForeground: "#211b19", accent: "#e5a66b", muted: "#3b2b24", border: "#74513c" }, font: { body: "Trebuchet MS, sans-serif", heading: "Arial, sans-serif" }, hero: { title: "Warm light, bold mood", subtitle: "TEST copper tones for expressive rooms.", ctaLabel: "Explore TEST lights", ctaHref: "/store" }, ...shared },
}

const hex = (v: unknown) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v)
const href = (v: unknown) => typeof v === "string" && (/^(\/|https:\/\/|mailto:)/.test(v))
export function validateTheme(value: unknown): ShopTheme {
  if (!value || typeof value !== "object") throw new Error("Invalid theme: expected object")
  const t = value as ShopTheme
  for (const key of ["id", "storeName", "seoSiteName"] as const) if (typeof t[key] !== "string" || !t[key]) throw new Error(`Invalid theme field: ${key}`)
  if (!t.logo || !t.logo.path || !t.logo.alt) throw new Error("Invalid theme field: logo")
  if (!Object.values(t.colors || {}).every(hex)) throw new Error("Invalid theme field: colors (expected hex colors)")
  if (!t.hero || !t.hero.title || !t.hero.subtitle || !t.hero.ctaLabel || !href(t.hero.ctaHref)) throw new Error("Invalid theme field: hero")
  if (!Array.isArray(t.nav) || t.nav.some(n => !n.label || !href(n.href))) throw new Error("Invalid theme field: nav")
  const logoFile = path.join(process.cwd(), "public", t.logo.path.replace(/^\//, ""))
  if (!fs.existsSync(logoFile)) throw new Error(`Invalid theme field: logo file does not exist: ${t.logo.path}`)
  return t
}
export function getTheme(id = process.env.NEXT_PUBLIC_SHOP_THEME): ShopTheme {
  if (!id || !themes[id]) throw new Error(`Unknown NEXT_PUBLIC_SHOP_THEME: ${id || "(unset)"}`)
  return validateTheme(themes[id])
}
