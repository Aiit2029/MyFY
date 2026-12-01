import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { test } from "node:test"
import { PaymentActions, PaymentSessionStatus } from "@medusajs/framework/utils"
import { AlipayPaymentService } from "./service"
import { signAlipayRsa2, type AlipayConfig } from "./crypto"
import { acceptNotification, merchantOwns, resolveStoreReturn, verifiedQuery } from "./settlement"
import type { LiveTrade } from "./trade-store"
import { validateCompletingCart } from "./complete"
import middlewares from "../../api/middlewares"

function keys() { return generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } }) }
const alipay = keys(), app = keys()
const origins = ["https://north.example.com", "https://craft.example.com"]
const config: AlipayConfig = { env: "production", appId: "2021000999999001", sellerId: "2088000999999001", privateKey: app.privateKey, alipayPublicKey: alipay.publicKey, notifyUrl: "https://api.example.com/alipay/notify", returnOrigins: origins, usdToCnyRate: 7.2, eurToCnyRate: 7.8 }
const row: LiveTrade = { out_trade_no: `live_${"f".repeat(32)}`, session_id: "payses_test", cart_id: "cart_craft", channel_id: "sc_craft", country_code: "de", app_id: config.appId!, seller_id: config.sellerId!, amount: "2.25", currency_code: "eur", cny_amount: "17.55", exchange_rate: "7.8", trade_no: null, order_id: null }
const env = { STUDIO_NORTH_CHANNEL_ID: "sc_north", STUDIO_CRAFT_CHANNEL_ID: "sc_craft", STUDIO_NORTH_URL: origins[0], STUDIO_CRAFT_URL: origins[1] }

test("pause blocks new order workflows with an existing system session, without blocking an already completed cart", () => {
  const previous = process.env.MYFY_CHECKOUT_PAUSED
  const cart = { id: "cart_open", total: 10, currency_code: "usd", completed_at: null as string | null,
    payment_collection: { payment_sessions: [{ id: "payses_test", provider_id: "pp_system_default", status: "pending" }] } }
  try {
    process.env.MYFY_CHECKOUT_PAUSED = "true"
    assert.throws(() => validateCompletingCart(cart), /checkout.*paused/i)
    assert.doesNotThrow(() => validateCompletingCart({ ...cart, completed_at: "2026-01-01" }))
    delete process.env.MYFY_CHECKOUT_PAUSED
    assert.doesNotThrow(() => validateCompletingCart(cart))
  } finally {
    if (previous === undefined) delete process.env.MYFY_CHECKOUT_PAUSED
    else process.env.MYFY_CHECKOUT_PAUSED = previous
  }
})

test("paused Store API hides providers and stops checkout writes before running any payment workflow", async () => {
  const previous = process.env.MYFY_CHECKOUT_PAUSED
  async function dispatch(path: string, method: "GET" | "POST", linked = false) {
    let status = 200, body: unknown, continued = false
    const req = { params: { id: "cart_example" }, scope: { resolve: () => ({ graph: async ({ entity, filters }: { entity: string; filters: unknown }) => {
      assert.equal(entity, "order_cart"); assert.deepEqual(filters, { cart_id: "cart_example" })
      return { data: linked ? [{ order_id: "order_existing" }] : [] }
    } }) } }
    const res = { setHeader() {}, status(value: number) { status = value; return this }, json(value: unknown) { body = value } }
    const guard = middlewares.routes?.find(route => route.matcher === path && route.methods?.includes(method))?.middlewares?.[0]
    if (guard) await guard(req as never, res as never, () => { continued = true })
    else continued = true
    return { status, body, continued }
  }
  try {
    process.env.MYFY_CHECKOUT_PAUSED = "true"
    const providers = await dispatch("/store/payment-providers", "GET")
    assert.deepEqual((providers.body as { payment_providers?: unknown[] } | undefined)?.payment_providers, [])
    for (const path of ["/store/payment-collections", "/store/payment-collections/:id/payment-sessions", "/store/payment-collections/:id/payment-sessions/:session_id", "/store/carts/:id/complete"]) {
      const result = await dispatch(path, "POST"); assert.equal(result.status, 503, path); assert.equal(result.continued, false, path)
    }
    assert.equal((await dispatch("/store/carts/:id/complete", "POST", true)).continued, true)
    delete process.env.MYFY_CHECKOUT_PAUSED
    assert.equal((await dispatch("/store/payment-collections/:id/payment-sessions", "POST")).continued, true)
  } finally {
    if (previous === undefined) delete process.env.MYFY_CHECKOUT_PAUSED
    else process.env.MYFY_CHECKOUT_PAUSED = previous
  }
})

test("return host and market come from the cart, not the browser", () => {
  assert.equal(resolveStoreReturn(row, config, env), `${origins[1]}/de/checkout/alipay-return`)
  assert.equal(resolveStoreReturn({ ...row, channel_id: "sc_north", country_code: "us" }, config, env), `${origins[0]}/us/checkout/alipay-return`)
  for (const overrides of [{ STUDIO_NORTH_CHANNEL_ID: "sc_craft" }, { STUDIO_CRAFT_URL: origins[0] }, { STUDIO_CRAFT_URL: "https://other.example.com" }]) assert.throws(() => resolveStoreReturn(row, config, { ...env, ...overrides }))
  assert.throws(() => resolveStoreReturn({ ...row, country_code: "../admin" }, config, env))
})

test("confirmation requires an existing live merchant quote, verified RSA2 evidence and the exact number of fen", async () => {
  const base = { out_trade_no: row.out_trade_no, trade_no: "2026113000000012345", trade_status: "TRADE_SUCCESS", total_amount: "17.55", app_id: row.app_id, seller_id: row.seller_id }
  const signed = (params: Record<string,string>) => ({ ...params, sign_type: "RSA2", sign: signAlipayRsa2(params, alipay.privateKey) })
  assert.equal(acceptNotification(row, signed(base), config), base.trade_no)
  assert.equal(acceptNotification(row, signed({ ...base, trade_status: "WAIT_BUYER_PAY" }), config), null)
  for (const change of [{ app_id: "" }, { seller_id: "other" }, { total_amount: "17.54" }, { total_amount: "17.551" }, { out_trade_no: "ali_old" }, { trade_no: "" }]) assert.throws(() => acceptNotification(row, signed({ ...base, ...change }), config))
  assert.throws(() => acceptNotification(row, { ...signed(base), sign_type: "HMAC" }, config))
  assert.throws(() => acceptNotification(row, { ...signed(base), sign: "invalid" }, config))
  assert.equal(merchantOwns({ ...row, out_trade_no: "ali_old" }, config), false)
  const result = { ok: true, outTradeNo: row.out_trade_no, tradeNo: base.trade_no, totalAmount: "17.55", tradeStatus: "TRADE_SUCCESS" }
  assert.equal(verifiedQuery(row, result), base.trade_no)
  for (const change of [{ ok: false }, { outTradeNo: "unrelated" }, { tradeNo: "" }, { totalAmount: "0.01" }, { tradeStatus: "WAIT_BUYER_PAY" }]) assert.equal(verifiedQuery(row, { ...result, ...change }), null)
})

test("disabled/legacy sessions can never initiate, authorize, capture, refund or use the generic webhook", async () => {
  const disabled = new AlipayPaymentService({}, {})
  const service = new AlipayPaymentService({}, config)
  await assert.rejects(disabled.initiatePayment({ amount: 1, currency_code: "cny" }))
  for (const provider of [disabled, service]) {
    const data = { id: "ali_historical", mode: "demo_simulator", status: "captured" }
    assert.notEqual((await provider.authorizePayment({ data })).status, PaymentSessionStatus.CAPTURED)
    assert.notEqual((await provider.getPaymentStatus({ data })).status, PaymentSessionStatus.CAPTURED)
    await assert.rejects(provider.capturePayment({ data }))
    await assert.rejects(provider.refundPayment({ data, amount: 1 }))
    assert.equal((await provider.getWebhookActionAndData({ data: {}, rawData: "", headers: {} })).action, PaymentActions.NOT_SUPPORTED)
  }
})
