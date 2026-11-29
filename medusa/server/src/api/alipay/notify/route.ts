import { createHash } from "node:crypto"
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import {
  resolveAlipayConfigFromEnv,
  verifyAlipayRsa2,
  verifyDemoWebhook,
} from "../../../modules/alipay-sandbox/crypto"
import {
  getAlipayTrade,
  isAlipayTradePaid,
  recordAlipayNotifyIdempotency,
  upsertAlipayTrade,
} from "../../../modules/alipay-sandbox/trade-store"

function parseParams(req: MedusaRequest): Record<string, string> {
  const out: Record<string, string> = {}
  const body = req.body
  if (typeof body === "string" && body.trim()) {
    for (const [k, v] of new URLSearchParams(body)) out[k] = v
    return out
  }
  if (body && typeof body === "object") {
    for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
      if (v !== undefined && v !== null) out[k] = String(v)
    }
    return out
  }
  const rawBody = (req as unknown as { rawBody?: Buffer | string }).rawBody
  if (rawBody) {
    const str = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody)
    for (const [k, v] of new URLSearchParams(str)) out[k] = v
  }
  return out
}

/**
 * Official Alipay OpenAPI async notify endpoint (application/x-www-form-urlencoded).
 * Must return HTTP 200 with literal plain-text body `success` upon verification.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Content-Type", "text/plain; charset=utf-8")
  res.setHeader("Cache-Control", "no-store")

  const config = resolveAlipayConfigFromEnv()
  const params = parseParams(req)
  const signType = params.sign_type || ""

  const verified =
    signType === "RSA2" && config.alipayPublicKey
      ? verifyAlipayRsa2(params, config.alipayPublicKey)
      : config.webhookSecret
        ? verifyDemoWebhook(params, config.webhookSecret)
        : false

  if (!verified) {
    res.status(400).send("failure")
    return
  }

  // Verify app_id when live Alipay APP_ID is configured
  if (config.appId && params.app_id && params.app_id !== config.appId) {
    res.status(400).send("failure")
    return
  }

  const outTradeNo = params.out_trade_no || ""
  const tradeStatus = params.trade_status || ""
  const tradeNo = params.trade_no || ""
  const totalAmount = params.total_amount || "0.00"
  if (!outTradeNo) {
    res.status(400).send("failure")
    return
  }

  const existing = await getAlipayTrade(outTradeNo)
  if (existing && existing.cny_amount && Number(existing.cny_amount) > 0) {
    const diff = Math.abs(Number(totalAmount) - Number(existing.cny_amount))
    if (!Number.isFinite(diff) || diff > 0.02) {
      res.status(400).send("failure")
      return
    }
  }

  const notifyKey =
    params.notify_id ||
    createHash("sha256").update(`${outTradeNo}:${tradeStatus}:${tradeNo}`).digest("hex")
  const firstTime = await recordAlipayNotifyIdempotency(`notify:${outTradeNo}:${notifyKey}`)
  if (!firstTime) {
    res.status(200).send("success")
    return
  }

  const updated = await upsertAlipayTrade({
    out_trade_no: outTradeNo,
    trade_no: tradeNo || null,
    trade_status: tradeStatus || "WAIT_BUYER_PAY",
    cny_amount: totalAmount,
    verified_source: "alipay_notify",
  })

  // Idempotently complete the cart into a Medusa order if cart_id is attached and paid
  if (isAlipayTradePaid(tradeStatus) && updated.cart_id && !updated.order_id) {
    try {
      const { result } = await completeCartWorkflow(req.scope).run({
        input: { id: updated.cart_id },
      })
      const orderId = (result as { id?: string } | undefined)?.id
      if (orderId) {
        await upsertAlipayTrade({
          out_trade_no: outTradeNo,
          order_id: orderId,
        })
      }
    } catch {
      // Cart may already have been completed concurrently by sync return_url; safe to ignore.
    }
  }

  res.status(200).send("success")
}
