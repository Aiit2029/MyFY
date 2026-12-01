import assert from "node:assert/strict"
import test from "node:test"
import { fixture, loadStudio } from "./site-studio-harness.mjs"

const env = { MEDUSA_BACKEND_URL: "http://store-backend:9000", NEXT_PUBLIC_MEDUSA_BACKEND_URL: "https://api.example.test", NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: "shop-scoped-test-key", R2_PUBLIC_URL: "https://media.example.test/shop" }
const api = (options) => loadStudio("modules/site-studio/server.ts", { env, ...options })
const region = { id: "reg_de", currency_code: "eur" }
const variant = (calculated_amount, currency_code) => ({ calculated_price: { calculated_amount, currency_code } })
const image = "https://cdn.shopify.com/s/files/1/lamp.v2.jpg?v=35"
const product = { id: "p1", handle: "reading-lamp", title: "Real lamp", thumbnail: image, images: [], variants: [variant(3, "usd"), variant(85, "eur"), variant(0, "EUR")], categories: [{ name: "Bedside lights", handle: "bedside" }] }

test("design requests use only this store's key with no caching, forwarding of user credentials or redirect", async () => {
  const seen = []
  const config = api({ fetch: async (url, init) => {
    seen.push([String(url), init]); return Response.json({ design: fixture() })
  } })
  assert.equal((await config.getPublishedDesign("north")).copy.de.title, fixture().copy.de.title)
  assert.equal(seen[0][0], "http://store-backend:9000/store/myfy/site-design/north")
  assert.equal(seen[0][1].cache, "no-store"); assert.equal(seen[0][1].redirect, "error")
  assert.equal(seen[0][1].credentials, "omit")
  const headers = new Headers(seen[0][1].headers)
  assert.equal(headers.get("x-publishable-api-key"), "shop-scoped-test-key")
  assert.equal(headers.has("authorization"), false); assert.equal(headers.has("cookie"), false)
})

test("broken, unexpected, draft, foreign or unconfigured publications never become a live design", async () => {
  for (const response of [Response.json({ draft: fixture() }), Response.json({ design: null }), Response.json({ design: fixture(), draft: fixture() }), Response.json({ design: { ...fixture(), accent: "red" } }), new Response("oops"), Response.json({ design: fixture() }, { status: 503 })]) {
    assert.equal(await api({ fetch: async () => response }).getPublishedDesign("north"), null)
  }
  assert.equal(await api({ fetch: async () => Response.json({ design: fixture() }) }).getPublishedDesign("craft"), null)
  let called = false
  assert.equal(await api({ env: { ...env, NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: "" }, fetch: () => { called = true } }).getPublishedDesign("north"), null)
  assert.equal(called, false)
})

test("anonymous catalogue requests select the actual region, key and calculated prices; products, categories and images are never invented", async () => {
  const calls = []
  const other = { ...product, id: "p2", handle: "wall-lamp", title: "Wall lamp", thumbnail: "https://images.invalid/a.png", images: [{ url: "https://media.example.test/shop/wall.webp" }], variants: [variant(15, "usd"), variant(null, "eur"), variant(-1, "eur")] }
  const result = await api({ fetch: async (url, init) => {
    calls.push([new URL(url), init]); return Response.json({ products: [product, other, product, { ...product, id: "p3", handle: "../cart" }] })
  } }).getStudioCatalog("north", region, "de", "zh")
  assert.equal(calls[0][0].pathname, "/store/products"); assert.equal(calls[0][0].searchParams.get("region_id"), "reg_de")
  assert.equal(calls[0][0].searchParams.get("country_code"), "de"); assert.equal(calls[0][0].searchParams.get("locale"), "zh")
  assert.equal(new Headers(calls[0][1].headers).get("x-publishable-api-key"), "shop-scoped-test-key")
  assert.match(calls[0][0].searchParams.get("fields"), /variants\.calculated_price/)
  assert.equal(result.currency, "EUR"); assert.equal(result.available, true)
  assert.deepEqual(Array.from(result.items, item => [item.title, item.image, item.amount, item.varies]), [["Real lamp", image, 0, true], ["Wall lamp", "https://media.example.test/shop/wall.webp", null, false]])
  assert.deepEqual(Array.from(result.categories, item => [item.name, item.href]), [["Bedside lights", "/categories/bedside"]])
})

test("a genuinely empty catalogue, an unavailable API and a missing local price are distinguishable", async () => {
  const empty = await api({ fetch: async () => Response.json({ products: [] }) }).getStudioCatalog("craft", region, "de", "en")
  assert.equal(empty.available, true); assert.equal(empty.items.length, 0)
  for (const fetch of [async () => { throw new Error("offline") }, async () => Response.json({ wrong: [] }), async () => new Response(null, { status: 502 })]) {
    const failed = await api({ fetch }).getStudioCatalog("craft", region, "de", "en")
    assert.equal(failed.available, false); assert.equal(failed.items.length, 0)
  }
})
