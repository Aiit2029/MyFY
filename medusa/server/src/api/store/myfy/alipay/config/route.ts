import type { MedusaStoreRequest, MedusaResponse } from "@medusajs/framework/http"
import { isAlipayLiveConfigured, resolveAlipayConfigFromEnv } from "../../../../../modules/alipay-sandbox/crypto"
import { resolveStoreReturn } from "../../../../../modules/alipay-sandbox/settlement"
import { ledgerReady } from "../../../../../modules/alipay-sandbox/trade-store"

export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const config = resolveAlipayConfigFromEnv(), channels = req.publishable_key_context?.sales_channel_ids
  let ready = false
  if (isAlipayLiveConfigured(config) && channels?.length === 1) {
    try { resolveStoreReturn({ channel_id: channels[0], country_code: "us" }, config); ready = await ledgerReady() } catch { ready = false }
  }
  res.json({ enabled: ready, configured: ready, env: "production", mode: ready ? "alipay_production" : "disabled",
    supported_currencies: ready ? ["cny", ...(config.usdToCnyRate ? ["usd"] : []), ...(config.eurToCnyRate ? ["eur"] : [])] : [] })
}
