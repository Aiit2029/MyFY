import assert from "node:assert/strict"
import { generateKeyPairSync, sign, verify } from "node:crypto"
import { test } from "node:test"
import {
  type AlipayConfig,
  buildAlipayPagePayUrl,
  convertAmountToCny,
  isAlipayLiveConfigured,
  queryAlipayTrade,
  refundAlipayTrade,
  resolveAlipayConfigFromEnv,
  signAlipayRsa2,
  verifyAlipayRsa2,
} from "./crypto"

const rsaPair = (modulusLength = 2048) => generateKeyPairSync("rsa", { modulusLength })
const merchant = rsaPair()
const platform = rsaPair()
const appId = "2026000000000001"
const sellerId = "2088000000000001"
const notifyUrl = "https://payments.example.test/alipay/notify"
const shop = "https://shop.example.test"
const returnUrl = `${shop}/us/checkout/alipay-return`
const gateway = "https://openapi.alipay.com/gateway.do"
const privateKey = merchant.privateKey.export({ type: "pkcs8", format: "pem" }).toString()
const alipayPublicKey = platform.publicKey.export({ type: "spki", format: "pem" }).toString()
const config: AlipayConfig = { appId, sellerId, privateKey, alipayPublicKey, notifyUrl, returnOrigins: [shop] }
const order = "ali_offline_1"
const trade = "2026113000000001"
const requestId = "refund_offline_1"
const payment = { outTradeNo: order, totalAmount: "10.00", subject: "Offline order", config, returnUrl }

test("only explicit production activation with complete merchant settings enables Alipay", () => {
  const env = {
    ALIPAY_ENABLED: "true", ALIPAY_APP_ID: appId, ALIPAY_SELLER_ID: sellerId,
    ALIPAY_PRIVATE_KEY: privateKey, ALIPAY_PUBLIC_KEY: alipayPublicKey, ALIPAY_NOTIFY_URL: notifyUrl,
    ALIPAY_RETURN_ORIGINS: `${shop}, https://second.example.test`,
  }
  const resolved = resolveAlipayConfigFromEnv(env)
  assert.equal(resolved.env, "production")
  assert.deepEqual(resolved.returnOrigins, [shop, "https://second.example.test"])
  assert.equal(isAlipayLiveConfigured(resolved), true)
  for (const override of [
    { MYFY_CHECKOUT_PAUSED: "true" },
    { ALIPAY_ENABLED: undefined }, { ALIPAY_ENABLED: "false" }, { ALIPAY_ENV: "sandbox" },
    { ALIPAY_ENV: "prod" }, { ALIPAY_DEMO_SIMULATOR: "true" }, { ALIPAY_GATEWAY_URL: gateway + "?test=1" },
    { ALIPAY_GATEWAY_URL: "https://openapi-sandbox.dl.alipaydev.com/gateway.do" },
    { ALIPAY_GATEWAY_URL: "https://openapi.alipay.com.example.test/gateway.do" },
    { ALIPAY_CURRENCY_MODE: "passthrough" },
  ]) {
    assert.equal(isAlipayLiveConfigured(resolveAlipayConfigFromEnv({ ...env, ...override })), false)
  }
})

test("readiness rejects incomplete credentials, ambiguous URLs and weak, misassigned or identical keys", () => {
  const weak = rsaPair(1024)
  const ec = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  for (const override of [
    { appId: "123" }, { sellerId: undefined }, { sellerId: "merchant" }, { sellerId: "208812345678901" },
    { notifyUrl: undefined }, { notifyUrl: "http://payments.example.test/alipay/notify" },
    { notifyUrl: notifyUrl + "?" }, { notifyUrl: notifyUrl + "#unused" }, { notifyUrl: notifyUrl + "/extra" },
    { notifyUrl: "https://user@payments.example.test/alipay/notify" }, { notifyUrl: "https://payments.example.test:8443/alipay/notify" },
    { returnOrigins: [] }, { returnOrigins: [shop, "http://second.example.test"] }, { returnOrigins: [returnUrl] },
    { returnOrigins: ["https://*.example.test"] }, { returnUrl: `https://other.example.test/us/checkout/alipay-return` },
    { privateKey: "not-a-key" }, { alipayPublicKey: undefined }, { alipayPublicKey: privateKey },
    { alipayPublicKey: merchant.publicKey.export({ type: "spki", format: "pem" }).toString() },
    { privateKey: weak.privateKey.export({ type: "pkcs8", format: "pem" }).toString() },
    { alipayPublicKey: weak.publicKey.export({ type: "spki", format: "pem" }).toString() },
    { alipayPublicKey: ec.publicKey.export({ type: "spki", format: "pem" }).toString() },
  ]) assert.equal(isAlipayLiveConfigured({ ...config, ...override }), false)
  assert.throws(() => buildAlipayPagePayUrl({ ...payment, config: {} }))
})

test("page and WAP links sign official gateway, configured merchant and allowed callback values", () => {
  const raw = {
    ...config, privateKey: merchant.privateKey.export({ type: "pkcs1", format: "der" }).toString("base64"),
    alipayPublicKey: alipayPublicKey.replace(/\r?\n/g, "\\n"),
  }
  for (const [method, productCode] of [
    ["alipay.trade.page.pay", "FAST_INSTANT_TRADE_PAY"], ["alipay.trade.wap.pay", "QUICK_WAP_WAY"],
  ] as const) {
    const input = { ...payment, config: raw, method, notifyUrl: "https://other.example.test/alipay/notify" }
    const built = buildAlipayPagePayUrl(input)
    const url = new URL(built.payUrl!)
    assert.equal(`${url.origin}${url.pathname}`, gateway)
    assert.equal(built.mode, "alipay_production")
    assert.equal(url.searchParams.get("notify_url"), notifyUrl)
    assert.equal(url.searchParams.get("return_url"), returnUrl)
    assert.equal(url.searchParams.get("sign_type"), "RSA2")
    const biz = JSON.parse(url.searchParams.get("biz_content")!)
    assert.deepEqual([biz.out_trade_no, biz.total_amount, biz.product_code, biz.seller_id], [order, "10.00", productCode, sellerId])
    const signature = url.searchParams.get("sign")!
    url.searchParams.delete("sign")
    url.searchParams.sort()
    const signed = Array.from(url.searchParams, ([key, value]) => `${key}=${value}`).join("&")
    assert.equal(verify("sha256", Buffer.from(signed), merchant.publicKey, Buffer.from(signature, "base64")), true)
  }
})

test("unlabelled DER key input must contain exactly the requested material, never a platform private key", () => {
  const platformDer = platform.publicKey.export({ type: "spki", format: "der" })
  for (const invalid of [
    platform.privateKey.export({ type: "pkcs8", format: "der" }),
    platform.privateKey.export({ type: "pkcs1", format: "der" }),
    Buffer.concat([platformDer, Buffer.from([0])]),
  ]) assert.equal(isAlipayLiveConfigured({ ...config, alipayPublicKey: invalid.toString("base64") }), false)
  assert.equal(isAlipayLiveConfigured({ ...config, alipayPublicKey: platformDer.toString("base64") }), true)
})

test("only exact regional return pages on allowed HTTPS origins may be signed", () => {
  for (const target of [
    returnUrl + "?cart_id=ignored", returnUrl + "#", returnUrl + "/", `${shop}/redirect`,
    `${shop}/extra/../us/checkout/alipay-return`, `${shop}/US/checkout/alipay-return`,
    "https://shop.example.test.other.test/us/checkout/alipay-return", "http://shop.example.test/us/checkout/alipay-return",
    "https://user@shop.example.test/us/checkout/alipay-return", "https://shop.example.test:444/us/checkout/alipay-return",
  ]) assert.throws(() => buildAlipayPagePayUrl({ ...payment, returnUrl: target }))
  for (const bad of ["0.00", "-1", "1e2", "0.001", "100000000.01"]) {
    assert.throws(() => buildAlipayPagePayUrl({ ...payment, totalAmount: bad }))
  }
  assert.throws(() => buildAlipayPagePayUrl({ ...payment, outTradeNo: "" }))
})

test("quotes only positive, cent-denominated CNY, USD or EUR at an explicitly configured rate", () => {
  assert.deepEqual(convertAmountToCny(140.39, "usd", { usdToCnyRate: 7.2 }), {
    cnyAmount: "1010.81", exchangeRate: 7.2, sourceCurrency: "USD",
  })
  assert.equal(convertAmountToCny(1, "eur", { eurToCnyRate: 1.005 }).cnyAmount, "1.01")
  assert.equal(convertAmountToCny(100, "cny").cnyAmount, "100.00")
  for (const bad of [0, -1, NaN, Infinity, 1.001, 100000000.01]) assert.throws(() => convertAmountToCny(bad, "cny"))
  for (const cur of ["usd", "eur", "jpy", undefined]) assert.throws(() => convertAmountToCny(1, cur))
  assert.throws(() => convertAmountToCny(1, "jpy", { currencyMode: "passthrough" }))
  for (const badRate of [0, -1, NaN, Infinity, 0.00001]) assert.throws(() => convertAmountToCny(0.01, "usd", { usdToCnyRate: badRate }))
})

test("notifications require a well-formed RSA2 signature by the platform public key", () => {
  const fields = { trade_status: "TRADE_SUCCESS", app_id: appId, out_trade_no: order }
  const signed = sign("sha256", Buffer.from(`app_id=${appId}&out_trade_no=${order}&trade_status=TRADE_SUCCESS`), platform.privateKey).toString("base64")
  const notify = { ...fields, sign_type: "RSA2", sign: signed }
  assert.equal(verifyAlipayRsa2(notify, alipayPublicKey), true)
  assert.equal(verifyAlipayRsa2({ ...notify, sign_type: "RSA" }, alipayPublicKey), false)
  assert.equal(verifyAlipayRsa2({ ...notify, sign: signed + "!" }, alipayPublicKey), false)
  assert.equal(verifyAlipayRsa2({ ...notify, sign: signAlipayRsa2(fields, privateKey) }, alipayPublicKey), false)
})

const queryNode = "alipay_trade_query_response"
const refundNode = "alipay_trade_refund_response"
const paid = { code: "10000", trade_status: "TRADE_SUCCESS", out_trade_no: order, trade_no: trade, total_amount: "10.00", seller_id: sellerId }
const refunded = { code: "10000", out_trade_no: order, trade_no: trade, refund_fee: "1.50", out_request_no: requestId, fund_change: "Y" }
const platformSignature = (node: string) => sign("sha256", Buffer.from(node), platform.privateKey).toString("base64")
const envelope = (name: string, node: string, signature = platformSignature(node)) => ` {"sign":${JSON.stringify(signature)},"${name}" : \n${node}\t}`
const reply = (text: string, status = 200): typeof fetch => async () => new Response(text, { status })
const query = (fetchImpl: typeof fetch) => queryAlipayTrade({ outTradeNo: order, tradeNo: trade, config, fetchImpl })
const refund = (fetchImpl: typeof fetch) => refundAlipayTrade({ outTradeNo: order, tradeNo: trade, refundAmount: "1.50", outRequestNo: requestId, config, fetchImpl })

test("signed query verifies the original UTF-8 node including whitespace, escapes and nested values", async () => {
  const raw = JSON.stringify({ ...paid, msg: "完成", opaque: [{ bracket: "}\"", value: 2 }, null] }, null, 2).replace("完成", "\\u5B8C成")
  const result = await query(async (url, init) => {
    assert.equal(String(url), gateway)
    assert.equal(init?.redirect, "error")
    assert.equal(new URLSearchParams(String(init?.body)).get("method"), "alipay.trade.query")
    return new Response(envelope(queryNode, raw))
  })
  assert.equal(result.ok, true)
  assert.equal(result.tradeStatus, "TRADE_SUCCESS")
  assert.equal(result.totalAmount, "10.00")
  const sameJsonDifferentBytes = JSON.stringify(JSON.parse(raw))
  assert.equal((await query(reply(envelope(queryNode, raw, platformSignature(sameJsonDifferentBytes))))).ok, false)
})

test("unsigned, altered, ambiguous, non-2xx or wrongly paired query responses never confirm payment", async () => {
  const node = JSON.stringify(paid)
  const signature = platformSignature(node)
  const duplicateMember = node.replace('"total_amount":', '"total_amount":"0.01","total_amount":')
  for (const text of [
    JSON.stringify({ [queryNode]: paid }), envelope(queryNode, node, "invalid"), envelope(queryNode, node.replace("10.00", "11.00"), signature),
    envelope(refundNode, node), envelope(queryNode, duplicateMember),
    `{"${queryNode}":${node},"alipay_trade_\\u0071uery_response":${node},"sign":"${signature}"}`,
    `{"${queryNode}":${node},"sign":"${signature}","sign":"${signature}"}`,
    `{"wrapper":{"${queryNode}":${node}},"sign":"${signature}"}`,
  ]) assert.equal((await query(reply(text))).ok, false)
  assert.equal((await query(reply(envelope(queryNode, node), 503))).ok, false)
  for (const invalid of [
    { out_trade_no: "different" }, { trade_no: "different" }, { trade_no: undefined }, { seller_id: "2088000000000002" },
    { app_id: "2026000000000002" }, { total_amount: undefined }, { total_amount: "0.00" }, { total_amount: "1e2" },
    { total_amount: 10 }, { trade_status: "UNKNOWN" },
  ]) assert.equal((await query(reply(envelope(queryNode, JSON.stringify({ ...paid, ...invalid }))))).ok, false)
})

test("refund confirmation requires a signed matching trade, valid refund amount and matching echoed IDs", async () => {
  const node = JSON.stringify(refunded, null, 1)
  const success = await refund(reply(envelope(refundNode, node)))
  assert.equal(success.ok, true)
  assert.equal(success.refundFee, "1.50")
  assert.equal((await refund(reply(JSON.stringify({ [refundNode]: refunded })))).ok, false)
  for (const invalid of [
    { out_trade_no: undefined }, { out_trade_no: "different" }, { trade_no: undefined }, { trade_no: "different" },
    { refund_fee: "0.20" }, { refund_fee: undefined }, { refund_fee: "NaN" },
    { out_request_no: "different" }, { seller_id: "2088000000000002" },
  ]) assert.equal((await refund(reply(envelope(refundNode, JSON.stringify({ ...refunded, ...invalid }))))).ok, false)
})

test("partial refunds compare the signed cumulative refund fee without sending it as the current refund", async () => {
  const request = { outTradeNo: order, tradeNo: trade, refundAmount: "1.50", expectedRefundFee: "5.00", outRequestNo: requestId, config }
  const result = await refundAlipayTrade({ ...request, fetchImpl: async (_url, init) => {
    const biz = JSON.parse(new URLSearchParams(String(init?.body)).get("biz_content")!)
    assert.equal(biz.refund_amount, "1.50")
    assert.equal(biz.out_request_no, requestId)
    return new Response(envelope(refundNode, JSON.stringify({ ...refunded, refund_fee: "5.0", out_request_no: undefined })))
  } })
  assert.equal(result.ok, true)
  assert.equal((await refundAlipayTrade({ ...request, fetchImpl: reply(envelope(refundNode, JSON.stringify(refunded))) })).ok, false)
})

test("invalid query/refund identifiers and amounts cannot dispatch a gateway operation", async () => {
  let calls = 0
  const fetchImpl: typeof fetch = async () => { calls++; return new Response("{}") }
  assert.equal((await queryAlipayTrade({ config, fetchImpl })).ok, false)
  for (const overrides of [{ outRequestNo: "" }, { refundAmount: "0" }, { expectedRefundFee: "0.10" }, { tradeNo: "invalid" }]) {
    assert.equal((await refundAlipayTrade({ config, fetchImpl, outTradeNo: order, tradeNo: trade, outRequestNo: requestId, refundAmount: "1.50", ...overrides })).ok, false)
  }
  assert.equal(calls, 0)
})
