"use server"

import { sdk } from "@lib/config"
import { getAuthHeaders, getCacheOptions } from "./cookies"
import { HttpTypes } from "@medusajs/types"

const isSupportedProvider = (id: string) =>
  id.startsWith("pp_alipay") || id === "pp_system_default"

export const listCartPaymentMethods = async (regionId: string) => {
  const headers = {
    ...(await getAuthHeaders()),
  }

  const next = {
    ...(await getCacheOptions("payment_providers")),
    revalidate: 60,
  }

  return sdk.client
    .fetch<HttpTypes.StorePaymentProviderListResponse>(
      `/store/payment-providers`,
      {
        method: "GET",
        query: { region_id: regionId },
        headers,
        next,
      }
    )
    .then(({ payment_providers }) =>
      payment_providers
        .filter((provider) => isSupportedProvider(provider.id))
        .sort((a, b) => {
          const aAli = a.id.startsWith("pp_alipay") ? 0 : 1
          const bAli = b.id.startsWith("pp_alipay") ? 0 : 1
          if (aAli !== bAli) return aAli - bAli
          return a.id > b.id ? 1 : -1
        })
    )
    .catch(() => {
      return null
    })
}
