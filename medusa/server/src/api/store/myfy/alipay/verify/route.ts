import type { MedusaStoreRequest, MedusaResponse } from "@medusajs/framework/http"
import { completePaidCart } from "../../../../../modules/alipay-sandbox/complete"
import { isAlipayLiveConfigured, resolveAlipayConfigFromEnv } from "../../../../../modules/alipay-sandbox/crypto"
import { confirmed, merchantOwns } from "../../../../../modules/alipay-sandbox/settlement"
import { getTrade } from "../../../../../modules/alipay-sandbox/trade-store"

export async function POST(req: MedusaStoreRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const config = resolveAlipayConfigFromEnv()
  if (!isAlipayLiveConfigured(config)) return res.status(503).json({ ok: false })
  const { cart_id, out_trade_no } = (req.body || {}) as { cart_id?: string; out_trade_no?: string }
  if (!cart_id || !out_trade_no) return res.status(400).json({ ok: false })
  try {
    const row = await getTrade(out_trade_no), channels = req.publishable_key_context?.sales_channel_ids
    if (!merchantOwns(row, config) || row.cart_id !== cart_id || channels?.length !== 1 || channels[0] !== row.channel_id) return res.status(404).json({ ok: false })
    const paid = await confirmed(row, config)
    if (!paid) return res.status(202).json({ ok: false, pending: true })
    const order = await completePaidCart(req.scope, paid)
    if (!order) return res.status(202).json({ ok: false, pending: true })
    return res.json({ ok: true, cart_id, out_trade_no, order_id: order.id, order_email: order.email })
  } catch { return res.status(503).json({ ok: false, pending: true }) }
}
