"use server"

import { sdk } from "@lib/config"
import { checkoutOrigin, isAlipay, isManual } from "@lib/checkout/payment"
import { isCheckoutPaused } from "@lib/checkout/availability"
import { getAuthHeaders } from "./cookies"
import { HttpTypes } from "@medusajs/types"

type GatewayConfig = { enabled?: boolean; configured?: boolean; mode?: string; supported_currencies?: string[] }

export const listCartPaymentMethods = async (regionId: string, currency: string) => {
  if (isCheckoutPaused() || !regionId) return []
  const headers = await getAuthHeaders()
  const [providers, config] = await Promise.all([
    sdk.client.fetch<HttpTypes.StorePaymentProviderListResponse>("/store/payment-providers", {
      method: "GET", query: { region_id: regionId }, headers, cache: "no-store",
    }).then(result => result.payment_providers).catch(() => []),
    checkoutOrigin() ? sdk.client.fetch<GatewayConfig>("/store/myfy/alipay/config", {
      method: "GET", headers, cache: "no-store",
    }).catch(() => null) : null,
  ])
  const live = config?.enabled === true && config.configured === true && config.mode === "alipay_production" &&
    Array.isArray(config.supported_currencies) && config.supported_currencies.some(code => typeof code === "string" && code.toLowerCase() === currency)
  return providers.filter(provider => isManual(provider.id) || (live && isAlipay(provider.id)))
    .sort((left, right) => Number(isAlipay(right.id)) - Number(isAlipay(left.id)))
}
