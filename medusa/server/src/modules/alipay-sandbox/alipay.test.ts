import { test } from "node:test"
import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { PaymentActions, PaymentSessionStatus } from "@medusajs/framework/utils"
import {
  ALIPAY_PROD_GATEWAY,
  ALIPAY_SANDBOX_GATEWAY,
  buildAlipayPagePayUrl,
  convertAmountToCny,
  queryAlipayTrade,
  signAlipayRsa2,
  signDemoWebhook,
  verifyAlipayRsa2,
  verifyDemoWebhook,
} from "./crypto"
import { AlipaySandboxPaymentService } from "./service"
import { upsertAlipayTrade } from "./trade-store"

process.env.MYFY_DISABLE_PG_ALIPAY = "1"

test("Alipay RSA2 signing, verification, production & sandbox page-pay URLs, CNY conversion, and tampered payload rejection", () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  })

  const built = buildAlipayPagePayUrl({
    outTradeNo: "ali_test_001",
    totalAmount: "199.50",
    subject: "TEST Nordic Pendant Lamp",
    config: {
      appId: "2021000123456789",
      privateKey,
      alipayPublicKey: publicKey,
      notifyUrl: "https://api.example.com/alipay/notify",
    },
    now: new Date("2026-11-29T08:00:00Z"),
  })

  assert.equal(built.mode, "alipay_sandbox")
  assert.ok(built.payUrl?.startsWith(`${ALIPAY_SANDBOX_GATEWAY}?`))
  assert.ok(built.params.sign.length > 50)

  const prodBuilt = buildAlipayPagePayUrl({
    outTradeNo: "ali_prod_001",
    totalAmount: "1010.81",
    subject: "Forlz North Pendant",
    config: {
      appId: "2021000999888777",
      privateKey,
      alipayPublicKey: publicKey,
      env: "production",
      notifyUrl: "https://api.forlz.com/alipay/notify",
      returnUrl: "https://north.forlz.com/us/checkout/alipay-return",
    },
    method: "alipay.trade.wap.pay",
    now: new Date("2026-11-29T08:00:00Z"),
  })
  assert.equal(prodBuilt.mode, "alipay_production")
  assert.ok(prodBuilt.payUrl?.startsWith(`${ALIPAY_PROD_GATEWAY}?`))
  assert.equal(prodBuilt.params.method, "alipay.trade.wap.pay")

  const convUsd = convertAmountToCny(140.39, "usd", { usdToCnyRate: 7.2 })
  assert.equal(convUsd.cnyAmount, "1010.81")
  assert.equal(convUsd.exchangeRate, 7.2)

  const convCny = convertAmountToCny(299, "cny")
  assert.equal(convCny.cnyAmount, "299.00")
  assert.equal(convCny.exchangeRate, 1)

  // Callback verification excludes sign_type per Alipay spec
  const notifyParams: Record<string, string> = {
    out_trade_no: "ali_test_001",
    trade_no: "202611292200140001",
    trade_status: "TRADE_SUCCESS",
    total_amount: "199.50",
    notify_id: "notify_001",
  }
  const sig = signAlipayRsa2(notifyParams, privateKey)
  assert.equal(verifyAlipayRsa2({ ...notifyParams, sign_type: "RSA2", sign: sig }, publicKey), true)
  assert.equal(
    verifyAlipayRsa2({ ...notifyParams, total_amount: "0.01", sign_type: "RSA2", sign: sig }, publicKey),
    false
  )
})

test("Alipay live mode blocks unpaid authorization and authorizes once trade_store confirms TRADE_SUCCESS", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  })

  // Test alipay.trade.query client with mocked fetch
  const qRes = await queryAlipayTrade({
    outTradeNo: "ali_q_001",
    config: { appId: "2021000123456789", privateKey, env: "production" },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          alipay_trade_query_response: {
            code: "10000",
            msg: "Success",
            trade_no: "2026113022001400999",
            out_trade_no: "ali_q_001",
            trade_status: "TRADE_SUCCESS",
            total_amount: "1010.81",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      ),
  })
  assert.equal(qRes.ok, true)
  assert.equal(qRes.tradeStatus, "TRADE_SUCCESS")
  assert.equal(qRes.tradeNo, "2026113022001400999")

  const liveSvc = new AlipaySandboxPaymentService(
    {},
    {
      appId: "2021000123456789",
      privateKey,
      alipayPublicKey: publicKey,
      env: "production",
      returnUrl: "https://north.forlz.com/us/checkout/alipay-return",
      usdToCnyRate: 7.2,
    }
  )
  const init = await liveSvc.initiatePayment({
    amount: 140.39,
    currency_code: "usd",
    data: { cart_id: "cart_live_1", country_code: "us" },
  })
  assert.equal(init.data?.mode, "alipay_production")
  assert.equal(init.data?.cny_amount, "1010.81")
  assert.ok(String(init.data?.pay_url).startsWith(`${ALIPAY_PROD_GATEWAY}?`))
  assert.ok(String(init.data?.wap_pay_url).startsWith(`${ALIPAY_PROD_GATEWAY}?`))

  // Simulate async notify confirmation in trade store -> authorizePayment succeeds with CAPTURED
  await upsertAlipayTrade({
    out_trade_no: init.id,
    trade_no: "2026113022001400888",
    trade_status: "TRADE_SUCCESS",
    cny_amount: "1010.81",
    verified_source: "alipay_notify",
  })
  const auth = await liveSvc.authorizePayment({ data: init.data })
  assert.equal(auth.status, PaymentSessionStatus.CAPTURED)
  assert.equal(auth.data?.trade_no, "2026113022001400888")
})

test("Alipay demo simulator handles authorize, capture, partial/full refund, and idempotent webhooks", async () => {
  const secret = "test-demo-webhook-secret"
  const svc = new AlipaySandboxPaymentService({}, { webhookSecret: secret, demoSimulator: true })

  const init = await svc.initiatePayment({ amount: 120, currency_code: "usd" })
  assert.equal(init.status, PaymentSessionStatus.PENDING)
  assert.equal(init.data?.mode, "demo_simulator")

  const failed = await svc.authorizePayment({ data: { ...init.data, simulate_outcome: "failed" } })
  assert.equal(failed.status, PaymentSessionStatus.ERROR)

  const auth = await svc.authorizePayment({ data: init.data })
  assert.equal(auth.status, PaymentSessionStatus.AUTHORIZED)
  assert.ok(auth.data?.trade_no)

  const cap = await svc.capturePayment({ data: auth.data })
  assert.equal(cap.data?.status, "captured")

  const partRefund = await svc.refundPayment({ data: cap.data, amount: 40 })
  assert.equal(partRefund.data?.status, "partially_refunded")
  assert.equal(partRefund.data?.refunded_amount, 40)

  const fullRefund = await svc.refundPayment({ data: partRefund.data, amount: 80 })
  assert.equal(fullRefund.data?.status, "refunded")
  assert.equal(fullRefund.data?.refunded_amount, 120)

  // Signed webhook succeeds once, replay is ignored (idempotency), forged signature fails
  const hookParams = {
    out_trade_no: String(init.id),
    trade_no: "202611290001",
    trade_status: "TRADE_SUCCESS",
    total_amount: "120.00",
    notify_id: "demo_notify_1",
  }
  const hookSig = signDemoWebhook(hookParams, secret)
  assert.equal(verifyDemoWebhook({ ...hookParams, sign: hookSig }, secret), true)

  const firstHook = await svc.getWebhookActionAndData({
    data: { ...hookParams, sign: hookSig },
    rawData: "",
    headers: {},
  })
  assert.equal(firstHook.action, PaymentActions.SUCCESSFUL)
  assert.equal(firstHook.data?.session_id, init.id)

  const replayHook = await svc.getWebhookActionAndData({
    data: { ...hookParams, sign: hookSig },
    rawData: "",
    headers: {},
  })
  assert.equal(replayHook.action, PaymentActions.NOT_SUPPORTED)

  const forgedHook = await svc.getWebhookActionAndData({
    data: { ...hookParams, sign: "forged" },
    rawData: "",
    headers: {},
  })
  assert.equal(forgedHook.action, PaymentActions.FAILED)
})
