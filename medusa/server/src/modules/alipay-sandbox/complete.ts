import { AsyncLocalStorage } from "node:async_hooks"
import type { MedusaContainer } from "@medusajs/framework/types"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { isCheckoutPaused } from "../../checkout/availability"
import { activeBinding } from "./settlement"
import { providerId, settledOrder, type LiveTrade } from "./trade-store"

export const completingAlipay = new AsyncLocalStorage<LiveTrade>()
type Session = { id: string; provider_id: string; status: string; data?: Record<string,unknown> }
export function validateCompletingCart(cart: { id: string; total: number; currency_code: string; completed_at?: string | Date | null; payment_collection?: { payment_sessions?: Session[] } }, row?: LiveTrade) {
  if (isCheckoutPaused() && !cart.completed_at) throw new Error("Checkout is paused.")
  if (!row) return
  const current = (cart.payment_collection?.payment_sessions ?? []).filter(session => ["pending","requires_more","pending_authorization","authorized","captured"].includes(session.status))
  if (!row.trade_no || cart.id !== row.cart_id || Number(cart.total) !== Number(row.amount) || cart.currency_code !== row.currency_code || current.length !== 1 || current[0].id !== row.session_id || current[0].provider_id !== providerId || current[0].data?.out_trade_no !== row.out_trade_no) throw new Error("Alipay payment does not match the current checkout. Reconciliation required.")
}

export async function completePaidCart(scope: MedusaContainer, row: LiveTrade) {
  if (!row.trade_no) return null
  const existing = await settledOrder(row)
  if (existing) return existing
  if (!await activeBinding(row)) return null
  await completingAlipay.run(row, () => completeCartWorkflow(scope).run({ input: { id: row.cart_id } }))
  return settledOrder(row)
}
