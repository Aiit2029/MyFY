import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { completePaidCart } from "../../../modules/alipay-sandbox/complete"
import { isAlipayLiveConfigured, resolveAlipayConfigFromEnv } from "../../../modules/alipay-sandbox/crypto"
import { acceptNotification, merchantOwns } from "../../../modules/alipay-sandbox/settlement"
import { getTrade, recordPaid } from "../../../modules/alipay-sandbox/trade-store"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Content-Type", "text/plain; charset=utf-8")
  const config = resolveAlipayConfigFromEnv()
  if (!isAlipayLiveConfigured(config)) return res.status(503).send("failure")
  const params = req.body as Record<string,string> | undefined
  if (!params || typeof params !== "object" || Object.values(params).some(value => typeof value !== "string")) return res.status(400).send("failure")
  try {
    const row = await getTrade(params.out_trade_no)
    if (!merchantOwns(row, config)) return res.status(400).send("failure")
    let tradeNo: string | null
    try { tradeNo = acceptNotification(row, params, config) } catch { return res.status(400).send("failure") }
    if (tradeNo) {
      const paid = await recordPaid(row, tradeNo)
      if (!await completePaidCart(req.scope, paid)) return res.status(503).send("failure")
    }
    return res.status(200).send("success")
  } catch { return res.status(503).send("failure") }
}
