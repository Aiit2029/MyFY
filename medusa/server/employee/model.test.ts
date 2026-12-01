import assert from "node:assert/strict"
import test from "node:test"
import { decodeItem, decodePage, decodeSites, entry, language, route, sections } from "./model"

test("staff see the functions of their current site role, not a union across sites", () => {
  assert.deepEqual(sections("viewer"), ["products", "orders"])
  assert.deepEqual(sections("catalog"), ["products"])
  assert.deepEqual(sections("orders"), ["orders"])
  const sites = decodeSites({ sites: [{ id: "north", name: "North", role: "catalog" }, { id: "craft", name: "Craft", role: "orders" }] })
  assert.deepEqual(entry(sites, "#craft/orders"), { site: sites[1], kind: "orders" })
  assert.equal(entry(sites, "#third/orders"), null)
  assert.equal(entry(sites, "#craft/products"), null)
  assert.equal(entry(sites, "#north/orders"), null)
  assert.equal(route(sites[1]), "#craft/orders")
  assert.deepEqual(decodeSites({ sites: [] }), [])
})

test("reject inconsistent identity and page state; no fabricated empty results", () => {
  const row = { id: "north", name: "North", role: "catalog" }
  assert.throws(() => decodeSites({ sites: [row, row] }))
  assert.throws(() => decodeSites({ sites: [{ ...row, role: "admin" }] }))
  assert.throws(() => decodePage({ rows: [], count: -1, offset: 0, limit: 20 }, 0))
  assert.throws(() => decodePage({ rows: [], count: 100, offset: 20, limit: 20 }, 0))
  assert.deepEqual(decodePage({ rows: [{ id: "prod_a", title: "Example", status: "draft" }], count: 1, offset: 0, limit: 20 }, 0).rows[0].title, "Example")
  assert.equal(language(null, "de-DE"), "de")
  assert.equal(language("en", "zh-CN"), "en")
})

test("a detail response must identify the requested row and never forward extra fields", () => {
  const item = { id:"order_a",title:"#1",status:"pending",created_at:"2026-01-01T12:00:00Z" }
  assert.deepEqual(decodeItem({item:{...item,metadata:"not for the screen"}},item.id),item)
  assert.throws(()=>decodeItem({item},"order_b"))
  assert.throws(()=>decodeItem({item:{...item,created_at:"invalid"}},item.id))
})
