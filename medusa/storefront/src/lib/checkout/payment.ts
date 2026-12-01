import type { HttpTypes } from "@medusajs/types"

export const ALIPAY_PROVIDER = "pp_alipay-sandbox_alipay-sandbox"
export const MANUAL_PROVIDER = "pp_system_default"
export const isAlipay = (id?: string) => id === ALIPAY_PROVIDER
export const isManual = (id?: string) => id === MANUAL_PROVIDER
export const isLiveTrade = (value: unknown): value is string =>
  typeof value === "string" && /^live_[a-f0-9]{32}$/.test(value) && value.length === 37
export const isOrderId = (value: unknown): value is string =>
  typeof value === "string" && /^order_[A-Za-z0-9_-]{1,80}$/.test(value) && value.trim() === value

export function checkoutOrigin() {
  const base = process.env.NEXT_PUBLIC_BASE_URL
  if (!base) return null
  try {
    const url = new URL(base)
    return url.protocol === "https:" && !url.port && (base === url.origin || base === `${url.origin}/`)
      ? url.origin : null
  } catch {
    return null
  }
}

export function checkoutReturnUrl(country: string) {
  const origin = checkoutOrigin()
  return origin && typeof country === "string" && country.length === 2 && /^[a-z]{2}$/.test(country)
    ? `${origin}/${country}/checkout/alipay-return` : null
}

export type PaymentMethods = { id: string }[]
export type CashierDevice = "mobile" | "desktop"
type Session = HttpTypes.StorePaymentSession
type CheckoutSelection = { kind: "manual"; session: Session } | {
  kind: "alipay"; session: Session; amount: string; trade: string; desktop: string; mobile: string
}

function cashierUrl(value: unknown, device: CashierDevice, amount: string, trade: string, returnUrl: string) {
  if (typeof value !== "string" || !value.startsWith("https://openapi.alipay.com/gateway.do?") || value.includes("#")) return null
  try {
    const url = new URL(value)
    const field = (key: string) => {
      const values = url.searchParams.getAll(key)
      return values.length === 1 ? values[0] : null
    }
    const mobile = device === "mobile"
    if (url.origin !== "https://openapi.alipay.com" || url.pathname !== "/gateway.do" ||
      field("method") !== (mobile ? "alipay.trade.wap.pay" : "alipay.trade.page.pay") ||
      field("return_url") !== returnUrl || field("sign_type") !== "RSA2" || !field("sign") || !field("app_id")) return null
    const content = JSON.parse(field("biz_content") ?? "null")
    return content?.out_trade_no === trade && content.total_amount === amount &&
      content.product_code === (mobile ? "QUICK_WAP_WAY" : "FAST_INSTANT_TRADE_PAY") ? value : null
  } catch {
    return null
  }
}

export function checkoutSelection(cart: HttpTypes.StoreCart, methods: PaymentMethods, country: string): CheckoutSelection | null {
  const collection = cart.payment_collection
  const sessions = collection?.payment_sessions?.filter(session => session.status !== "canceled" && session.status !== "error")
  if (!collection || sessions?.length !== 1) return null
  const session = sessions[0]
  if (!session.id || session.status !== "pending" || !methods.some(method => method.id === session.provider_id)) return null
  if (isManual(session.provider_id)) return { kind: "manual", session }
  const data = session.data
  const returnUrl = checkoutReturnUrl(country)
  if (!isAlipay(session.provider_id) || !returnUrl || !data || data.mode !== "alipay_production" ||
    data.cart_id !== cart.id || data.session_id !== session.id || !isLiveTrade(data.out_trade_no) ||
    !Number.isFinite(cart.total) || cart.total <= 0 || data.amount !== cart.total || session.amount !== cart.total || collection.amount !== cart.total ||
    !cart.currency_code || [data.currency_code, session.currency_code, collection.currency_code].some(currency => currency !== cart.currency_code) ||
    typeof data.cny_amount !== "string" || !/^(?:0|[1-9]\d*)\.\d{2}$/.test(data.cny_amount) ||
    !Number.isFinite(Number(data.cny_amount)) || Number(data.cny_amount) <= 0) return null
  const desktop = cashierUrl(data.pay_url, "desktop", data.cny_amount, data.out_trade_no, returnUrl)
  const mobile = cashierUrl(data.wap_pay_url, "mobile", data.cny_amount, data.out_trade_no, returnUrl)
  return desktop && mobile ? { kind: "alipay", session, trade: data.out_trade_no, amount: data.cny_amount, desktop, mobile } : null
}

export const checkoutAddressReady = (cart: HttpTypes.StoreCart) =>
  !!(cart.shipping_address && cart.billing_address && cart.email && cart.shipping_methods?.length)
