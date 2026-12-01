import { randomUUID } from "node:crypto"
import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { StudioError } from "../site-studio/errors"
import { draftInput } from "../site-studio/product-draft"
import { TeamError, type Role } from "./policy"

type SiteSummary = { id: string; name: string; role: Role }
type ResolvedSite = SiteSummary & { channelId: string }
type Database = Pick<Knex, "raw">
type Summary = { id: string; title: string; status: string }
type Detail = Summary & { created_at: Date | string }
type PageRecord = (Summary | { id: null; title: null; status: null }) & { total: number | string }
type CreateProduct = (product: ReturnType<typeof draftInput> & { handle: string }) => Promise<{ id: string }[]>

const activeChannel = "channel.id = ? and channel.deleted_at is null and channel.is_disabled = false"
const selections = {
  products: `select item.id, item.title, item.status, item.created_at from product as item
    where item.deleted_at is null and exists (
      select 1 from product_sales_channel as link join sales_channel as channel on channel.id = link.sales_channel_id
      where ${activeChannel} and link.product_id = item.id and link.deleted_at is null
    )`,
  orders: `select item.id, '#' || cast(item.display_id as text) as title, item.status, item.created_at
    from "order" as item join sales_channel as channel on channel.id = item.sales_channel_id
    where ${activeChannel} and item.deleted_at is null and item.is_draft_order = false`,
} as const

function checkedQuery(query: unknown, allowed: readonly string[] = []) {
  if (!query || typeof query !== "object" || Array.isArray(query) || Object.keys(query).some(key => !allowed.includes(key))) {
    throw new TeamError(400, "Unsupported query parameters")
  }
  return query as Record<string, unknown>
}

function pageNumber(input: unknown, fallback: number, min: number, max: number) {
  if (input === undefined) return fallback
  if (typeof input !== "string" || !/^(0|[1-9][0-9]{0,9})$/.test(input) || Number(input) < min || Number(input) > max) {
    throw new TeamError(400, "Invalid pagination")
  }
  return Number(input)
}

export function listSiteSummaries(sites: readonly SiteSummary[], query: unknown) {
  checkedQuery(query)
  return { sites: sites.map(({ id, name, role }) => ({ id, name, role })) }
}

export async function listItems(db: Database, site: ResolvedSite, resource: keyof typeof selections, query: unknown) {
  const params = checkedQuery(query, ["offset", "limit"])
  const offset = pageNumber(params.offset, 0, 0, 2147483647)
  const limit = pageNumber(params.limit, 20, 1, 100)
  const { rows } = await db.raw<{ rows: PageRecord[] }>(`
    with scoped as not materialized (${selections[resource]})
    select page.id, page.title, page.status, totals.total from (select count(*) as total from scoped) as totals
    left join (select id, title, status, created_at from scoped order by created_at desc, id asc limit ? offset ?) as page on true
    order by page.created_at desc, page.id asc`, [site.channelId, limit, offset])
  return { rows: rows.flatMap(row => row.id === null ? [] : [{ id: row.id, title: row.title, status: row.status }]),
    count: Number(rows[0].total), offset, limit }
}

export async function getItem(db: Database, site: ResolvedSite, resource: keyof typeof selections, id: string, query: unknown) {
  checkedQuery(query)
  if (!id || id.length > 255 || id.includes("\0")) throw new TeamError(404, "Item not found")
  const { rows: [row] } = await db.raw<{ rows: Detail[] }>(`${selections[resource]} and item.id = ?`, [site.channelId, id])
  if (!row) throw new TeamError(404, "Item not found")
  return { item: { id: row.id, title: row.title, status: row.status, created_at: new Date(row.created_at).toISOString() } }
}

export async function createDraft(site: ResolvedSite, body: unknown, query: unknown, create: CreateProduct) {
  checkedQuery(query)
  let product: ReturnType<typeof draftInput>
  try { product = draftInput(body, site.channelId) }
  catch (error) {
    if (error instanceof StudioError) throw new TeamError(error.status, error.message)
    throw error
  }
  const created = await create({ ...product, handle: `draft-${randomUUID()}` })
  if (created.length !== 1 || typeof created[0]?.id !== "string" || !created[0].id) throw new TeamError(503, "Could not confirm draft creation")
  return { id: created[0].id }
}
