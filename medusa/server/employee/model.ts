export type Role = "viewer" | "catalog" | "orders"
export type Kind = "products" | "orders"
export type Locale = "en" | "zh" | "de"
export type Site = { id: string; name: string; role: Role }
export type Row = { id: string; title: string; status: string }
export type Page = { rows: Row[]; offset: number; count: number; limit: number }
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value)
const validId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value)

export function sections(role: Role): Kind[] {
  return role === "viewer" ? ["products", "orders"] : role === "catalog" ? ["products"] : ["orders"]
}
export function language(saved: string | null, browser: string): Locale {
  const value = ["de", "zh", "en"].includes(saved ?? "") ? saved : browser.toLowerCase().split("-")[0]
  return value === "zh" || value === "de" ? value : "en"
}
export function route(site: Site, kind = sections(site.role)[0]) { return `#${site.id}/${kind}` }
export function entry(sites: Site[], hash: string) {
  const match = /^#([A-Za-z0-9_-]+)\/(products|orders)$/.exec(hash)
  const site = sites.find(item => item.id === match?.[1]); const kind = match?.[2] as Kind
  return site && sections(site.role).includes(kind) ? { site, kind } : null
}
export function decodeSites(value: unknown): Site[] {
  if (!record(value) || !Array.isArray(value.sites)) throw Error("Invalid sites")
  const sites = value.sites.map((item: unknown) => {
    if (!record(item) || !validId(item.id) || typeof item.name !== "string" || !item.name.trim() || !["viewer", "catalog", "orders"].includes(String(item.role))) throw Error("Invalid site")
    return { id: item.id, name: item.name, role: item.role as Role }
  })
  if (new Set(sites.map(site => site.id)).size !== sites.length) throw Error("Duplicate site")
  return sites
}
export function decodePage(value: unknown, offset: number): Page {
  if (!record(value) || !Array.isArray(value.rows) || value.offset !== offset || value.limit !== 20 || typeof value.count !== "number" || !Number.isSafeInteger(value.count) || value.count < 0 || value.rows.length > Math.min(20, Math.max(0,value.count-offset))) throw Error("Invalid page")
  const rows = value.rows.map((item: unknown) => {
    if (!record(item) || !validId(item.id) || typeof item.title !== "string" || typeof item.status !== "string") throw Error("Invalid row")
    return { id: item.id, title: item.title, status: item.status }
  })
  return { rows, offset, count: value.count, limit: 20 }
}
export function decodeItem(value: unknown, id: string): Row & { created_at: string } {
  if (!record(value) || !record(value.item)) throw Error("Invalid detail")
  const item = value.item
  if (!validId(id) || item.id !== id || typeof item.title !== "string" || typeof item.status !== "string" || typeof item.created_at !== "string" || !Number.isFinite(Date.parse(item.created_at))) throw Error("Invalid detail")
  return { id, title:item.title, status:item.status, created_at:item.created_at }
}
