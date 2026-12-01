import assert from "node:assert/strict"
import test, { type TestContext } from "node:test"
import { GET as sites } from "../api/team-api/sites/route"
import { GET as products, POST as draft } from "../api/team-api/sites/[site]/products/route"
import { GET as product } from "../api/team-api/sites/[site]/products/[id]/route"
import { GET as orders } from "../api/team-api/sites/[site]/orders/route"
import { GET as order } from "../api/team-api/sites/[site]/orders/[id]/route"
import { tokenDigest } from "./identity-crypto"
import { memoryDb } from "./identity-db.test-helper"

const origin = "https://team.example.invalid"
const routes = [sites, products, product, orders, order, draft]

function enableFeature(context: TestContext) {
  const env = { TEAM_ACCESS_ENABLED: process.env.TEAM_ACCESS_ENABLED, TEAM_ACCESS_ORIGIN: process.env.TEAM_ACCESS_ORIGIN }
  context.after(() => { for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value
  } })
  process.env.TEAM_ACCESS_ENABLED = "true"
  process.env.TEAM_ACCESS_ORIGIN = origin
}

async function call(route: typeof sites, headers: Record<string, string> = {}, extra: object = {}) {
  const request = { method: route === draft ? "POST" : "GET", params: { site: "north", id: "example" }, query: {},
    body: { title: "Lamp" }, headers, scope: { resolve() { assert.fail("unexpected database or workflow call") } }, ...extra }
  const response = { code: 200, headers: {} as Record<string, string>, body: undefined as unknown,
    setHeader(name: string, value: string) { this.headers[name.toLowerCase()] = value },
    status(code: number) { this.code = code; return this }, json(body: unknown) { this.body = body; return this } }
  await route(request as never, response as never)
  return response
}

test("every commerce route is private, feature-gated and unavailable without an employee session", async context => {
  enableFeature(context)
  const sameOrigin = { origin, "content-type": "application/json" }
  for (const [enabled, expectedStatus] of [["false", 404], ["true", 401]] as const) {
    process.env.TEAM_ACCESS_ENABLED = enabled
    for (const route of routes) {
      const response = await call(route, sameOrigin)
      assert.equal(response.code, expectedStatus)
      assert.match(response.headers["cache-control"], /no-store/)
      assert.deepEqual(Object.keys(response.body as object), ["message"])
    }
  }
  assert.equal((await call(draft, { ...sameOrigin, origin: "https://other.example.invalid" })).code, 403)
  assert.equal((await call(draft, { ...sameOrigin, "content-type": "text/plain" })).code, 415)
})

test("the same employee session gets exactly each site's allowed commerce routes, including after revocation", async context => {
  enableFeature(context)
  const db = await memoryDb()
  context.after(() => db.destroy())
  db.client.config.postProcessResponse = result => Array.isArray(result)
    ? Object.defineProperty(result, "rows", { value: result, configurable: true }) : result
  await db.raw("create table product (id text primary key, title text, status text, created_at text, deleted_at text)")
  await db.raw("create table product_sales_channel (product_id text, sales_channel_id text, deleted_at text)")
  await db.raw('create table "order" (id text primary key, sales_channel_id text, display_id integer, status text, is_draft_order boolean, created_at text, deleted_at text)')
  await db("myfy_team_staff").insert({ id: "employee", name: "Sample", email: "team@example.invalid", password_hash: "unused" })
  const token = "a1".repeat(32)
  await db("myfy_team_session").insert({ staff_id: "employee", token_hash: tokenDigest(token), expires_at: new Date(Date.now() + 60_000).toISOString() })
  const created_at = "2026-11-24T00:00:00.000Z"
  for (const [site, role, display_id] of [["north", "catalog", 1], ["craft", "orders", 2], ["third", null, 3]] as const) {
    const channel = `sc_${site}`
    await db("sales_channel").insert({ id: channel })
    await db("myfy_team_site").insert({ id: site, name: site, channel_id: channel })
    if (role) await db("myfy_team_grant").insert({ staff_id: "employee", site_id: site, role })
    await db("product").insert({ id: `prod_${site}`, title: `Lamp ${site}`, status: "draft", created_at })
    await db("product_sales_channel").insert({ product_id: `prod_${site}`, sales_channel_id: channel })
    await db("order").insert({ id: `order_${site}`, display_id, sales_channel_id: channel, status: "pending", is_draft_order: false, created_at })
  }
  const scope = { resolve(key: string) { assert.equal(key, "__pg_connection__"); return db } }
  const headers = { origin, "content-type": "application/json", cookie: `myfy_team_session=${token}` }
  const signed = (route: typeof sites, site: string, id?: string, body?: object) => call(route, headers, { scope, params: { site, id }, body })
  assert.deepEqual((await signed(sites, "")).body, { sites: [
    { id: "craft", name: "craft", role: "orders" }, { id: "north", name: "north", role: "catalog" },
  ] })
  const lamp = { id: "prod_north", title: "Lamp north", status: "draft" }
  const sale = { id: "order_craft", title: "#2", status: "pending" }
  assert.deepEqual((await signed(products, "north")).body, { rows: [lamp], count: 1, offset: 0, limit: 20 })
  assert.deepEqual((await signed(product, "north", lamp.id)).body, { item: { ...lamp, created_at } })
  assert.deepEqual((await signed(orders, "craft")).body, { rows: [sale], count: 1, offset: 0, limit: 20 })
  assert.deepEqual((await signed(order, "craft", sale.id)).body, { item: { ...sale, created_at } })
  assert.equal((await signed(product, "north", "prod_third")).code, 404)
  assert.equal((await signed(order, "craft", "order_north")).code, 404)
  for (const [site, route] of [["north", orders], ["north", order], ["craft", products], ["craft", product], ["craft", draft]] as const) {
    assert.equal((await signed(route, site, "example")).code, 403)
  }
  for (const route of [products, product, orders, order, draft]) assert.equal((await signed(route, "third", "example")).code, 404)
  assert.equal((await signed(draft, "north", undefined, { title: "Lamp", status: "published" })).code, 400)
  await db("myfy_team_grant").where({ staff_id: "employee", site_id: "north" }).update({ role: "viewer" })
  assert.equal((await signed(orders, "north")).code, 200)
  assert.equal((await signed(draft, "north")).code, 403)
  await db("myfy_team_grant").where({ staff_id: "employee", site_id: "north" }).delete()
  for (const route of [products, product, orders, order, draft]) assert.equal((await signed(route, "north", "example")).code, 404)
  assert.equal((await signed(orders, "craft")).code, 200)
})
