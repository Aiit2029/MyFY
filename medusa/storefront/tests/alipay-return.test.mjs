import { test } from "node:test"
import assert from "node:assert/strict"
import React from "react"
import { loadCheckout, trade } from "./alipay-harness.mjs"

const paid = { ok: true, cart_id: "cart_owner", out_trade_no: trade, order_id: "order_example", order_email: "buyer@example.test" }
function proxy(cookie, upstream, status = 200, env = {}) {
  const calls = { forwards: [], receipts: [], clears: 0 }
  const { POST } = loadCheckout("app/api/alipay-verify/route", { env, stubs: {
    "@lib/data/cookies": { getCartId: async () => cookie, setOrderReceipt: async (...args) => { calls.receipts.push(args) }, removeCartId: async () => { calls.clears++ } },
    "next/server": { NextResponse: Response },
  }, globals: { fetch: async (url, options) => {
    calls.forwards.push({ url, ...options, body: JSON.parse(options.body) })
    if (upstream instanceof Error) throw upstream
    return Response.json(upstream, { status })
  } } })
  return { calls, post: (body = { out_trade_no: trade }, data = {}) => POST(new Request("https://store.example/api/alipay-verify", {
    method: "POST", headers: { "Content-Type": "application/json", ...data }, body: JSON.stringify(body),
  })) }
}

test("a paused return cannot turn a stale payment into a new order or receipt", async () => {
  const { calls, post } = proxy("cart_owner", paid, 200, { MYFY_CHECKOUT_PAUSED: "true" })
  const result = await post()
  assert.equal(result.status, 503)
  assert.deepEqual(calls, { forwards: [], receipts: [], clears: 0 })
})

test("return verification sends only the cookie's cart and current trade, exposes only an order ID", async () => {
  const { calls, post } = proxy("cart_owner", { ...paid, trade_no: "private", message: "private" })
  const result = await post({ cart_id: "cart_other", out_trade_no: trade, params: { sign: "untrusted", cart_id: "cart_other" } })
  assert.equal(result.status, 200)
  assert.deepEqual(calls.forwards[0].body, { cart_id: "cart_owner", out_trade_no: trade })
  assert.equal(calls.forwards[0].cache, "no-store")
  assert.equal(calls.forwards[0].redirect, "error")
  assert.deepEqual(await result.json(), { ok: true, order_id: "order_example" })
  assert.deepEqual(calls.receipts, [["order_example", "buyer@example.test"]]); assert.equal(calls.clears, 1)
  assert.match(result.headers.get("cache-control"), /no-store/)
})

test("missing cookie, foreign-origin request or malformed/old trade never reach Medusa", async () => {
  for (const [cookie, body, headers] of [[null, { cart_id: "cart_other", out_trade_no: trade }], ["cart_owner", null], ["cart_owner", {}], ["cart_owner", { out_trade_no: "ali_legacy" }], ["cart_owner", { out_trade_no: trade }, { Origin: "https://other.example" }]]) {
    const { calls, post } = proxy(cookie, paid)
    const result = await post(body, headers)
    assert.ok(result.status >= 400)
    assert.match(result.headers.get("cache-control"), /no-store/)
    assert.equal(calls.forwards.length + calls.receipts.length + calls.clears, 0)
  }
})

test("a receipt requires a paid, matched cart, matched reference and usable order", async () => {
  for (const [upstream, status] of [[{ ...paid, cart_id: "cart_other" }, 200], [{ ...paid, out_trade_no: "live_00000000000000000000000000000000" }, 200], [{ ...paid, pending: true }, 202], [{ ...paid, order_id: "../other" }, 200], [{ ...paid, order_email: "" }, 200], [{ ...paid, ok: false }, 200], [null, 200]]) {
    const { calls, post } = proxy("cart_owner", upstream, status)
    const result = await post(); const publicBody = await result.json()
    assert.equal(publicBody.ok, false)
    assert.equal(publicBody.order_id, undefined); assert.equal(publicBody.order_email, undefined)
    assert.deepEqual(calls.receipts, []); assert.equal(calls.clears, 0)
  }
})

test("pending and upstream errors keep the cart and do not expose raw response or exception details", async () => {
  for (const [upstream, upstreamStatus, expectedStatus] of [[{ pending: true, order_email: "private" }, 202, 202], [{ message: "PRIVATE_INTERNAL_DETAIL" }, 404, 404], [new Error("PRIVATE_INTERNAL_DETAIL"), 500, 502]]) {
    const { calls, post } = proxy("cart_owner", upstream, upstreamStatus)
    const result = await post(); const text = await result.text()
    assert.equal(result.status, expectedStatus)
    assert.doesNotMatch(text, /private|order_email/i)
    assert.equal(calls.receipts.length + calls.clears, 0)
  }
})

test("the browser submits only the reference, never callback parameters or storage identities", async () => {
  const requests = [], destinations = []
  let start, signalRequest
  const madeRequest = new Promise(resolve => { signalRequest = resolve })
  const page = loadCheckout("app/[countryCode]/(checkout)/checkout/alipay-return/page", { stubs: {
    react: { ...React, useState: initial => [initial, () => {}], useEffect: effect => { start = effect }, useRef: value => ({ current: value }), useCallback: fn => fn },
    "@lib/market/context": { useShopLanguage: () => "de" },
    "@modules/common/components/localized-client-link": () => null,
    "next/navigation": {
      useParams: () => ({ countryCode: "de" }), useRouter: () => ({ replace: path => destinations.push(path) }),
      useSearchParams: () => new URLSearchParams({ out_trade_no: trade, cart_id: "cart_other", sign: "discard" }),
    },
  }, globals: { window: { sessionStorage: { getItem: () => JSON.stringify({ cart_id: "cart_storage" }) } }, fetch: async (path, options) => {
    requests.push({ path, body: JSON.parse(options.body) }); signalRequest()
    return Response.json({ ok: true, order_id: "order_example" })
  } } }).default
  const content = page().props.children
  content.type(content.props); start(); await madeRequest; await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(requests, [{ path: "/api/alipay-verify", body: { out_trade_no: trade } }])
  assert.deepEqual(destinations, ["/de/order/order_example/confirmed"])
})
