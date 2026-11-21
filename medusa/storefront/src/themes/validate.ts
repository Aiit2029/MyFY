import type { ShopTheme } from "./types.ts"
/** Pure validation: safe in client and Edge bundles. */
export function validateTheme(value: unknown, registryKey?: string): ShopTheme {
  const t = value as ShopTheme
  const fail = (field: string, rule: string): never => {
    throw new Error(
      `Invalid theme "${registryKey || t?.id || "(unknown)"}": ${field} ${rule}`
    )
  }
  const str = (v: unknown, field: string) => {
    if (typeof v !== "string" || !v.trim())
      fail(field, "must be a non-empty string")
  }
  const href = (v: unknown, field: string) => {
    if (
      typeof v !== "string" ||
      !/^(\/(?!\/)|https:\/\/[^\s]+|mailto:[^\s]+)[^\s]*$/.test(v) ||
      /[\\]/.test(v)
    )
      fail(field, "must be a valid /, https:// or mailto: href")
  }
  const array = (v: unknown, field: string) => {
    if (!Array.isArray(v) || !v.length) fail(field, "must be a non-empty array")
  }
  const links = (v: ShopTheme["nav"], field: string) => {
    array(v, field)
    v.forEach((n, i) => {
      str(n?.label, `${field}[${i}].label`)
      href(n?.href, `${field}[${i}].href`)
    })
  }
  if (!t || typeof t !== "object") fail("theme", "must be an object")
  for (const key of ["id", "storeName", "seoSiteName"] as const)
    str(t[key], key)
  if (registryKey && t.id !== registryKey) fail("id", "must match registry key")
  str(t.logo?.alt, "logo.alt")
  if (
    typeof t.logo?.path !== "string" ||
    !t.logo.path.startsWith(`/themes/${t.id}/`) ||
    !t.logo.path.endsWith(".svg") ||
    t.logo.path.includes("..") ||
    t.logo.path.includes("\\")
  )
    fail("logo.path", `must be an SVG under /themes/${t.id}/`)
  for (const key of [
    "background",
    "foreground",
    "primary",
    "primaryForeground",
    "accent",
    "muted",
    "border",
  ] as const) {
    if (
      typeof t.colors?.[key] !== "string" ||
      !/^#[0-9a-f]{6}$/i.test(t.colors[key])
    )
      fail(`colors.${key}`, "must be a #rrggbb hex color")
  }
  for (const key of ["body", "heading"] as const)
    str(t.font?.[key], `font.${key}`)
  for (const key of ["title", "subtitle", "ctaLabel"] as const)
    str(t.hero?.[key], `hero.${key}`)
  href(t.hero?.ctaHref, "hero.ctaHref")
  links(t.nav, "nav")
  array(t.footer?.columns, "footer.columns")
  t.footer.columns.forEach((c, i) => {
    str(c?.title, `footer.columns[${i}].title`)
    links(c?.links, `footer.columns[${i}].links`)
  })
  str(t.footer?.contactText, "footer.contactText")
  str(t.footer?.copyright, "footer.copyright")
  if (t.home !== undefined) {
    str(t.home?.featuredTitle, 'home.featuredTitle')
    str(t.home?.featuredSubtitle, 'home.featuredSubtitle')
  }
  if (t.announcement !== undefined && typeof t.announcement !== "string")
    fail("announcement", "must be a string")
  return t
}
