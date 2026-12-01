import { isAlipayLiveConfigured, queryAlipayTrade, verifyAlipayRsa2, type AlipayConfig, type AlipayTradeQueryResult } from "./crypto"
import { binding, liveReference, recordPaid, type LiveTrade, type SessionBinding } from "./trade-store"

export function merchantOwns(row: LiveTrade | null, config: AlipayConfig): row is LiveTrade {
  return !!row && liveReference(row.out_trade_no) && row.app_id === config.appId && row.seller_id === config.sellerId && isAlipayLiveConfigured(config)
}

export function resolveStoreReturn(row: Pick<SessionBinding, "channel_id" | "country_code">, config: AlipayConfig, env = process.env) {
  const channels = [env.STUDIO_NORTH_CHANNEL_ID, env.STUDIO_CRAFT_CHANNEL_ID], origins = [env.STUDIO_NORTH_URL, env.STUDIO_CRAFT_URL]
  const origin = origins[channels.indexOf(row.channel_id)]
  if (!channels.every(Boolean) || new Set(channels).size !== 2 || !origins.every(value => value && config.returnOrigins?.includes(value)) || new Set(origins).size !== 2 || !origin || !/^[a-z]{2}$/.test(row.country_code)) throw new Error("Storefront mapping is unavailable")
  return `${origin}/${row.country_code}/checkout/alipay-return`
}

export function sameFen(left: string | undefined, right: string) {
  return !!left && /^\d{1,10}(\.\d{1,2})?$/.test(left) && Number(left) > 0 && Number(left) === Number(right)
}

const paid = (status: string | undefined) => status === "TRADE_SUCCESS" || status === "TRADE_FINISHED"
const validTradeNo = (value: unknown): value is string => typeof value === "string" && /^\d{1,64}$/.test(value)

export function acceptNotification(row: LiveTrade, params: Record<string,string>, config: AlipayConfig) {
  if (!merchantOwns(row, config) || params.sign_type !== "RSA2" || !verifyAlipayRsa2(params, config.alipayPublicKey!) || params.app_id !== row.app_id || params.seller_id !== row.seller_id || params.out_trade_no !== row.out_trade_no || !sameFen(params.total_amount, row.cny_amount) || !validTradeNo(params.trade_no) || (row.trade_no && params.trade_no !== row.trade_no)) throw new Error("Unverified Alipay notification")
  if (paid(params.trade_status)) return params.trade_no
  if (params.trade_status === "TRADE_CLOSED" || params.trade_status === "WAIT_BUYER_PAY") return null
  throw new Error("Unknown payment status")
}

export function verifiedQuery(row: LiveTrade, result: AlipayTradeQueryResult) {
  return result.ok && result.outTradeNo === row.out_trade_no && validTradeNo(result.tradeNo) && paid(result.tradeStatus) && sameFen(result.totalAmount,row.cny_amount) && (!row.trade_no || result.tradeNo === row.trade_no) ? result.tradeNo : null
}

export async function confirmed(row: LiveTrade, config: AlipayConfig) {
  if (!merchantOwns(row, config)) throw new Error("Alipay merchant unavailable")
  if (row.trade_no) return row
  const result = await queryAlipayTrade({ outTradeNo: row.out_trade_no, config })
  const tradeNo = verifiedQuery(row, result)
  return tradeNo ? recordPaid(row, tradeNo) : null
}

export async function activeBinding(row: LiveTrade, duringAuthorization = false) {
  const session = await binding(row.session_id, duringAuthorization)
  return !!session && session.cart_id === row.cart_id && session.channel_id === row.channel_id && session.currency_code === row.currency_code && session.country_code === row.country_code && Number(session.amount) === Number(row.amount)
}
