import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { test } from "node:test"
import { parseCommand } from "../../site-studio/design"
import { adminRequest, createSiteProduct, productTitle, readRegistry, readSnapshot, verifyWrite } from "./api"
import { commercePath, nativeListPath, readCommerce } from "./commerce"
import { chooseSite, currentTab, designIssue, equalDesign, previewTarget, readyFromFrame, template } from "./model"

const north = { id: "north" as const, name: "Forlz North", channelId: "sc_n", storefrontUrl: "https://north.example" }
const craft = { id: "craft" as const, name: "Forlz Craft", channelId: "sc_c", storefrontUrl: "https://craft.example" }

test("selecting a store opens products; only the explicit old design link opens the editor", () => {
  assert.equal(currentTab("?site=north"), "products")
  assert.equal(currentTab("?site=craft&tab=garbled"), "products")
  assert.equal(currentTab("?site=craft&tab=design"), "design")
})

test("an explicit site wins over memory; ambiguous or invalid links never silently open another site", () => {
  assert.equal(chooseSite("?site=craft&tab=orders", "north"), "craft")
  assert.equal(chooseSite("", "craft"), "craft")
  for (const search of ["?site=", "?site=unknown", "?site=north&site=craft"]) assert.equal(chooseSite(search, "north"), null)
  assert.equal(chooseSite("", null), null)
})

test("missing and ambiguous channel mappings cannot open unfiltered admin requests", () => {
  assert.deepEqual(readRegistry({ sites: [craft, north] }), [north, craft])
  assert.deepEqual(readRegistry({ sites: [north, { ...craft, channelId: null }] }).map(site => site.channelId), [null, null])
  assert.deepEqual(readRegistry({ sites: [north, { ...craft, channelId: north.channelId }] }).map(site => site.channelId), [null, null])
  assert.throws(() => readRegistry({ sites: [north] }))
  assert.throws(() => commercePath("orders", "", "", 0))
  assert.throws(() => nativeListPath("products", "", ""))
})

test("a product draft submits only the normalized title to its site's endpoint, never a client channel or publication status", async () => {
  const requests: string[] = []
  const fetcher: typeof fetch = async (url, options) => {
    requests.push(String(url))
    assert.equal(options?.method, "POST"); assert.equal(options?.credentials, "same-origin")
    assert.deepEqual(JSON.parse(String(options?.body)), { title: "陶土 Lamp" })
    return new Response(JSON.stringify({ id: "prod_verified" }), { status: 201 })
  }
  assert.equal(await createSiteProduct("craft", "  陶土 Lamp  ", undefined, fetcher), "prod_verified")
  for (const title of ["", "  ", "<b>bad</b>", "Two\nlines", "a".repeat(121), "\nBad"]) {
    assert.equal(productTitle(title), null)
    await assert.rejects(createSiteProduct("north", title, undefined, fetcher))
  }
  assert.deepEqual(requests, ["/admin/myfy/site-studio/craft/products"])
})

test("unconfirmed creation never redirects to an untrusted path or retries the POST", async () => {
  let calls = 0
  for (const payload of [{}, { id: "../orders" }, { id: "https://external.example" }, { id: "order_1" }]) {
    const fetcher: typeof fetch = async () => { calls++; return new Response(JSON.stringify(payload), { status: 201 }) }
    await assert.rejects(createSiteProduct("north", "Light", undefined, fetcher), { status: 502 })
  }
  const timeout: typeof fetch = async () => { calls++; throw new DOMException("timeout", "TimeoutError") }
  await assert.rejects(createSiteProduct("craft", "Clay", undefined, timeout))
  assert.equal(calls, 5)
})

test("native API search and pagination always keep an array-valued sales channel; dashboard links use its query parser", () => {
  for (const kind of ["products", "orders"] as const) {
    const url = new URL(commercePath(kind, craft.channelId, " lamp & linen ", 20), "https://admin.example")
    assert.equal(url.pathname, `/admin/${kind}`)
    assert.deepEqual(url.searchParams.getAll("sales_channel_id[]"), ["sc_c"])
    assert.equal(url.searchParams.get("offset"), "20")
    assert.equal(url.searchParams.get("q"), "lamp & linen")
    const native = new URL(nativeListPath(kind, "sc_c", "linen"), "https://admin.example")
    assert.equal(native.searchParams.get("sales_channel_id"), "sc_c")
    assert.equal(native.searchParams.get("q"), "linen")
  }
})

test("an ignored backend filter or malformed response fails closed instead of listing another site's records", () => {
  const product = { id: "prod_1", title: "Lamp", status: "published", sales_channels: [{ id: "sc_n" }, { id: "sc_c" }] }
  assert.equal(readCommerce({ products: [product], count: 1 }, "products", "sc_n").rows[0].shared, true)
  assert.throws(() => readCommerce({ products: [{ ...product, sales_channels: [{ id: "sc_c" }] }], count: 1 }, "products", "sc_n"))
  assert.throws(() => readCommerce({ orders: [{ id: "ord_1", sales_channel_id: "sc_c" }], count: 1 }, "orders", "sc_n"))
  assert.throws(() => readCommerce({}, "orders", "sc_n"))
  assert.deepEqual(readCommerce({ orders: [], count: 0 }, "orders", "sc_n"), { rows: [], count: 0 })
})

test("preview accepts only the registered origin and current iframe's ready message for the selected brand", () => {
  assert.deepEqual(previewTarget(north.storefrontUrl, "de", "zh", "https://admin.example"), { origin: north.storefrontUrl, src: "https://north.example/de/studio-preview?lang=zh" })
  for (const url of [null, "/", "https://admin.example", "http://public.example", "https://user@north.example", "https://north.example/path", "https://*.example"]) {
    assert.equal(previewTarget(url, "us", "de", "https://admin.example"), null)
  }
  const frame = {} as Window
  const ready = { origin: north.storefrontUrl, source: frame, data: { type: "myfy.studio.ready", site: "north" } }
  assert.equal(readyFromFrame(ready, north.storefrontUrl, frame, "north"), true)
  assert.equal(readyFromFrame(ready, craft.storefrontUrl, frame, "north"), false)
  assert.equal(readyFromFrame(ready, north.storefrontUrl, {} as Window, "north"), false)
  assert.equal(readyFromFrame(ready, north.storefrontUrl, frame, "craft"), false)
  assert.equal(readyFromFrame({ ...ready, source: null }, north.storefrontUrl, null, "north"), false)
})

test("brand starting points match the real preview and validate with the server; metadata is never sent inside a design", () => {
  const storefront = JSON.parse(readFileSync(resolve(__dirname, "../../../../storefront/src/modules/site-studio/defaults.json"), "utf8"))
  for (const site of ["north", "craft"] as const) {
    const design = template(site)
    assert.deepEqual(design, storefront[site])
    assert.equal(designIssue(design, site), null)
    assert.doesNotThrow(() => parseCommand({ action: "save", revision: 0, design }, site))
    assert.ok(designIssue({ ...design, secret: "not-a-design-field" }, site))
    assert.ok(designIssue({ ...design, heroHref: "//external.example" }, site))
    assert.ok(designIssue({ ...design, sections: [] }, site))
    assert.ok(designIssue({ ...design, navigation: [{ href: "/store", labels: { en: "Shop", zh: "", de: "Shop" } }] }, site))
    assert.ok(designIssue({ ...design, heroImage: "/themes/unregistered/a.jpg" }, site))
  }
})

test("revision and returned content must acknowledge a mutation; JSONB object-key order is immaterial", () => {
  const design = template("north")
  const original = { revision: 3, draft: design, published: null, canRollback: false }
  assert.throws(() => readSnapshot({ ...original, revision: -1 }, "north"))
  assert.throws(() => readSnapshot({ ...original, draft: {} }, "north"))
  assert.ok(equalDesign(design, { ...design, copy: { de: design.copy.de, en: design.copy.en, zh: design.copy.zh } }))
  assert.throws(() => verifyWrite(original, original, { action: "publish", revision: 3 }))
  assert.throws(() => verifyWrite(original, { ...original, revision: 4 }, { action: "publish", revision: 3 }))
  assert.doesNotThrow(() => verifyWrite(original, { ...original, revision: 4, published: design, canRollback: true }, { action: "publish", revision: 3 }))
})

test("same-origin session only, no token, no redirects; HTTP errors never masquerade as data", async () => {
  let requests = 0
  const fetcher: typeof fetch = async (url, options) => {
    requests++
    assert.equal(url, "/admin/myfy/site-studio/north")
    assert.equal(options?.credentials, "same-origin")
    assert.equal(options?.mode, "same-origin")
    assert.equal(options?.redirect, "error")
    assert.equal(options?.cache, "no-store")
    assert.equal(new Headers(options?.headers).has("Authorization"), false)
    return new Response(JSON.stringify({ message: "revision conflict" }), { status: 409 })
  }
  await assert.rejects(adminRequest("https://external.example/admin/orders", undefined, undefined, fetcher))
  assert.equal(requests, 0)
  await assert.rejects(adminRequest("/admin/myfy/site-studio/north", undefined, { action: "publish", revision: 1 }, fetcher), { status: 409 })
  assert.equal(requests, 1)
})
