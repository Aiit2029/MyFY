import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import {
  isAlipayLiveConfigured,
  queryAlipayTrade,
  resolveAlipayConfigFromEnv,
  verifyAlipayRsa2,
} from "../../../../../modules/alipay-sandbox/crypto"
import {
  getAlipayTrade,
  isAlipayTradePaid,
  upsertAlipayTrade,
} from "../../../../../modules/alipay-sandbox/trade-store"

/**
 * Verifies Alipay sync return_url parameters (and/or queries Alipay OpenAPI directly),
 * then idempotently completes the cart into a paid Medusa order.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const body = (req.body ?? {}) as {
    cart_id?: string
    out_trade_no?: string
    params?: Record<string, string>
  }

  const returnParams = body.params ?? {}
  const outTradeNo = String(body.out_trade_no || returnParams.out_trade_no || "").trim()
  if (!outTradeNo) {
    res.status(400).json({ ok: false, message: "Missing out_trade_no from Alipay return." })
    return
  }

  const config = resolveAlipayConfigFromEnv()
  let trade = await getAlipayTrade(outTradeNo)
  const cartId = String(body.cart_id || trade?.cart_id || "").trim()

  // 1. Check if already verified paid by async notify_url
  let paid = Boolean(trade && isAlipayTradePaid(trade.trade_status))
  let tradeNo = trade?.trade_no || returnParams.trade_no || ""
  let tradeStatus = trade?.trade_status || "WAIT_BUYER_PAY"

  // 2. Verify sync return RSA2 signature if Alipay public key is configured
  const hasReturnSign = Boolean(returnParams.sign && config.alipayPublicKey)
  const returnSigValid = hasReturnSign
    ? verifyAlipayRsa2(returnParams, config.alipayPublicKey!)
    : false

  // 3. Actively query Alipay OpenAPI to confirm authoritative trade status
  if (!paid && isAlipayLiveConfigured(config)) {
    try {
      const queried = await queryAlipayTrade({
        outTradeNo,
        tradeNo: tradeNo || undefined,
        config,
      })
      if (queried.ok && queried.tradeStatus) {
        tradeStatus = queried.tradeStatus
        tradeNo = queried.tradeNo || tradeNo
        if (isAlipayTradePaid(queried.tradeStatus)) {
          paid = true
          trade = await upsertAlipayTrade({
            out_trade_no: outTradeNo,
            cart_id: cartId || null,
            trade_no: tradeNo || null,
            trade_status: queried.tradeStatus,
            cny_amount: queried.totalAmount || returnParams.total_amount || trade?.cny_amount || "0.00",
            verified_source: returnSigValid ? "return_sig_and_query" : "alipay_trade_query",
          })
        }
      }
    } catch {
      // Fall back to return signature check if query transiently fails
    }
  }

  // Fallback: if RSA2 return signature itself is cryptographically valid and trade_no is present
  if (!paid && returnSigValid && returnParams.trade_no) {
    paid = true
    tradeStatus = "TRADE_SUCCESS"
    tradeNo = returnParams.trade_no
    trade = await upsertAlipayTrade({
      out_trade_no: outTradeNo,
      cart_id: cartId || null,
      trade_no: tradeNo,
      trade_status: tradeStatus,
      cny_amount: returnParams.total_amount || trade?.cny_amount || "0.00",
      verified_source: "alipay_return_rsa2",
    })
  }

  if (!paid) {
    res.status(202).json({
      ok: false,
      pending: true,
      out_trade_no: outTradeNo,
      trade_status: tradeStatus,
      message: "Alipay payment is still pending confirmation. Please wait a moment or refresh.",
    })
    return
  }

  // 4. Return existing order if notify_url already completed the cart
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  if (trade?.order_id) {
    const { data } = await query.graph({
      entity: "order",
      fields: ["id", "email", "display_id"],
      filters: { id: trade.order_id },
    })
    const existingOrder = data[0] as unknown as { id: string; email?: string; display_id?: string | number } | undefined
    res.json({
      ok: true,
      order_id: trade.order_id,
      order_email: existingOrder?.email || trade.order_email || "",
      display_id: existingOrder?.display_id ?? null,
      trade_no: tradeNo,
      trade_status: tradeStatus,
    })
    return
  }

  if (!cartId) {
    res.status(400).json({
      ok: false,
      message: "Payment succeeded on Alipay, but cart_id could not be resolved. Contact support with your Alipay trade number.",
      trade_no: tradeNo,
    })
    return
  }

  // 5. Complete the Medusa cart into a real paid Order
  try {
    const { result } = await completeCartWorkflow(req.scope).run({
      input: { id: cartId },
    })
    const orderId = (result as { id?: string } | undefined)?.id
    if (!orderId) {
      res.status(500).json({ ok: false, message: "Unable to finalize order after Alipay verification." })
      return
    }
    const { data } = await query.graph({
      entity: "order",
      fields: ["id", "email", "display_id"],
      filters: { id: orderId },
    })
    const createdOrder = data[0] as unknown as { id: string; email?: string; display_id?: string | number } | undefined
    await upsertAlipayTrade({
      out_trade_no: outTradeNo,
      order_id: orderId,
      order_email: createdOrder?.email || null,
    })
    res.json({
      ok: true,
      order_id: orderId,
      order_email: createdOrder?.email || "",
      display_id: createdOrder?.display_id ?? null,
      trade_no: tradeNo,
      trade_status: tradeStatus,
    })
  } catch (err) {
    // Check once more if notify_url completed it during our race
    const refreshed = await getAlipayTrade(outTradeNo)
    if (refreshed?.order_id) {
      res.json({
        ok: true,
        order_id: refreshed.order_id,
        order_email: refreshed.order_email || "",
        trade_no: tradeNo,
        trade_status: tradeStatus,
      })
      return
    }
    res.status(500).json({
      ok: false,
      message: err instanceof Error ? err.message : "Failed to complete order after Alipay payment.",
      trade_no: tradeNo,
    })
  }
}
