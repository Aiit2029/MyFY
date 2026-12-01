import { NextResponse } from "next/server"
import { getCartId, removeCartId, setOrderReceipt } from "@lib/data/cookies"
import { checkoutOrigin, isLiveTrade, isOrderId } from "@lib/checkout/payment"
import { isCheckoutPaused } from "@lib/checkout/availability"

const backend = process.env.MEDUSA_BACKEND_URL || process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
const publishableKey = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""
const reply = (body: { ok: boolean; pending?: boolean; order_id?: string }, status: number) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } })

export async function POST(request: Request) {
  if (isCheckoutPaused()) return reply({ ok: false }, 503)
  const origin = request.headers.get("origin")
  if (origin && origin !== checkoutOrigin()) return reply({ ok: false }, 403)
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return reply({ ok: false }, 415)
  const body = await request.json().catch(() => null)
  const trade = body?.out_trade_no
  if (!isLiveTrade(trade)) return reply({ ok: false }, 400)
  const cartId = await getCartId()
  if (!cartId) return reply({ ok: false }, 403)

  try {
    const upstream = await fetch(`${backend}/store/myfy/alipay/verify`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-publishable-api-key": publishableKey },
      body: JSON.stringify({ cart_id: cartId, out_trade_no: trade }),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(25_000),
    })
    const data = await upstream.json()
    if (upstream.status === 202 && data?.pending === true) return reply({ ok: false, pending: true }, 202)
    if (!upstream.ok) return reply({ ok: false }, upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502)
    if (upstream.status !== 200 || data?.ok !== true || data.pending || data.cart_id !== cartId || data.out_trade_no !== trade ||
      !isOrderId(data.order_id) || typeof data.order_email !== "string" || !data.order_email.trim()) return reply({ ok: false }, 502)

    await setOrderReceipt(data.order_id, data.order_email)
    await removeCartId()
    return reply({ ok: true, order_id: data.order_id }, 200)
  } catch {
    return reply({ ok: false }, 502)
  }
}
