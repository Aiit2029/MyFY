import { test } from "node:test"
import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { PaymentActions, PaymentSessionStatus } from "@medusajs/framework/utils"
import {
  buildAlipayPagePayUrl,
  signAlipayRsa2,
  signDemoWebhook,
  verifyAlipayRsa2,
  verifyDemoWebhook,
} from "./crypto"
import { AlipaySandboxPaymentService } from "./service"

test("Alipay RSA2 signing, verification, page-pay URL, and tampered payload rejection", () => {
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
      notifyUrl: "https://api.example.com/hooks/payment/alipay-sandbox_alipay-sandbox",
    },
    now: new Date("2026-11-29T08:00:00Z"),
  })

  assert.equal(built.mode, "alipay_sandbox")
  assert.ok(built.payUrl?.startsWith("https://openapi-sandbox.dl.alipaydev.com/gateway.do?"))
  assert.ok(built.params.sign.length > 50)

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

test("Alipay sandbox service handles authorize, capture, partial/full refund, and idempotent webhooks", async () => {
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
