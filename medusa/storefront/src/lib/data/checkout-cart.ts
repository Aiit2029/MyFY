import "server-only"
import type { HttpTypes } from "@medusajs/types"
import { sdk } from "@lib/config"
import { getAuthHeaders, getCartId } from "./cookies"

const sessionFields = "*payment_collection,*payment_collection.payment_sessions"
const paymentFields = `id,region_id,currency_code,total,email,*shipping_address,*billing_address,*shipping_methods,${sessionFields}`
const displayFields = `*items,*region,*items.product,*items.variant,*items.thumbnail,*items.metadata,+items.total,*promotions,+shipping_methods.name,${sessionFields}`

export async function retrieveCheckoutCart(forDisplay = false) {
  const id = await getCartId()
  if (!id || !/^cart_[A-Za-z0-9_-]+$/.test(id)) return null
  return sdk.client.fetch<HttpTypes.StoreCartResponse>(`/store/carts/${encodeURIComponent(id)}`, {
    method: "GET", query: { fields: forDisplay ? displayFields : paymentFields }, headers: await getAuthHeaders(), cache: "no-store",
  }).then(({ cart }) => cart?.id === id ? cart : null).catch(() => null)
}
