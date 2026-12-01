import { ResponseError, validId } from "./api"
import { record } from "./model"
import type { Tab } from "./model"

export type Kind = Exclude<Tab, "design">
export const pageSize = 20
export type CommerceRow = { id: string; title: string; secondary?: string; status: string; shared: boolean; date?: string; total?: number; currency?: string }
export type CommercePage = { rows: CommerceRow[]; count: number }

function scope(channel: string) {
  if (!validId(channel)) throw new ResponseError(503)
  return channel
}

export function commercePath(kind: Kind, channel: string, query: string, offset: number): string {
  const fields = kind === "products" ? "id,title,handle,status,sales_channels.id" : "id,display_id,custom_display_id,status,created_at,currency_code,total,sales_channel_id"
  const params = new URLSearchParams({ "sales_channel_id[]": scope(channel), limit: String(pageSize), offset: String(offset), fields, order: "-created_at" })
  if (query.trim()) params.set("q", query.trim())
  return `/admin/${kind}?${params}`
}

export function nativeListPath(kind: Kind, channel: string, query: string): string {
  const params = new URLSearchParams({ sales_channel_id: scope(channel) })
  if (query) params.set("q", query)
  return `/${kind}?${params}`
}

export function readCommerce(value: unknown, kind: Kind, channel: string): CommercePage {
  scope(channel)
  if (!record(value) || !Array.isArray(value[kind]) || typeof value.count !== "number" || !Number.isSafeInteger(value.count) || value.count < value[kind].length) throw new ResponseError(502)
  const rows: CommerceRow[] = value[kind].map((item: unknown) => {
    if (!record(item) || !validId(item.id) || typeof item.status !== "string") throw new ResponseError(502)
    if (kind === "products") {
      if (typeof item.title !== "string" || !Array.isArray(item.sales_channels) || !item.sales_channels.every(row => record(row) && validId(row.id)) || !item.sales_channels.some(row => row.id === channel)) throw new ResponseError(502)
      return { id: item.id, title: item.title, secondary: typeof item.handle === "string" ? item.handle : undefined, status: item.status, shared: item.sales_channels.some(row => row.id !== channel) }
    }
    if (item.sales_channel_id !== channel) throw new ResponseError(502)
    const amount = typeof item.total === "number" || (typeof item.total === "string" && /^-?\d+(\.\d+)?$/.test(item.total)) ? Number(item.total) : NaN
    return { id: item.id, title: typeof item.custom_display_id === "string" && item.custom_display_id ? item.custom_display_id : typeof item.display_id === "number" ? `#${item.display_id}` : item.id,
      status: item.status, shared: false, date: typeof item.created_at === "string" && Number.isFinite(Date.parse(item.created_at)) ? item.created_at : undefined,
      total: Number.isFinite(amount) ? amount : undefined, currency: typeof item.currency_code === "string" && /^[a-z]{3}$/i.test(item.currency_code) ? item.currency_code.toUpperCase() : undefined }
  })
  return { rows, count: value.count }
}
