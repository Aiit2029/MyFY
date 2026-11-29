import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  isAlipayLiveConfigured,
  resolveAlipayConfigFromEnv,
  resolveAlipayGateway,
} from "../../../../../modules/alipay-sandbox/crypto"

export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "public, max-age=30")
  const config = resolveAlipayConfigFromEnv()
  const configured = isAlipayLiveConfigured(config)
  const { mode } = resolveAlipayGateway(config)
  res.json({
    enabled: process.env.ALIPAY_ENABLED !== "false",
    configured,
    mode: configured ? mode : "demo_simulator",
    env: config.env ?? "sandbox",
    usd_to_cny_rate: config.usdToCnyRate ?? 7.2,
    eur_to_cny_rate: config.eurToCnyRate ?? 7.8,
  })
}
