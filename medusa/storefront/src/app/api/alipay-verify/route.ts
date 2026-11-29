import { NextResponse } from "next/server"
import { getCartId, removeCartId, setOrderReceipt } from "@lib/data/cookies"

const BACKEND_URL =
  process.env.MEDUSA_BACKEND_URL ||
  process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL ||
  "http://localhost:9000"
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""

export async function POST(request: Request) {
  let body: { cart_id?: string; out_trade_no?: string; params?: Record<string, string> }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid JSON payload" }, { status: 400 })
  }

  const cookieCartId = await getCartId()
  const cartId = body.cart_id || cookieCartId || undefined

  try {
    const upstream = await fetch(`${BACKEND_URL}/store/myfy/alipay/verify`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": PUBLISHABLE_KEY,
      },
      body: JSON.stringify({
        cart_id: cartId,
        out_trade_no: body.out_trade_no,
        params: body.params ?? {},
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    })

    const data = (await upstream.json().catch(() => ({ ok: false, message: "Invalid verify response" }))) as {
      ok?: boolean
      order_id?: string
      order_email?: string
      trade_no?: string
      pending?: boolean
      message?: string
    }

    if (upstream.ok && data.ok && data.order_id) {
      await setOrderReceipt(data.order_id, data.order_email || "")
      await removeCartId()
    }

    return NextResponse.json(data, {
      status: upstream.status,
      headers: { "Cache-Control": "private, no-store" },
    })
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: `Alipay verification unreachable: ${(err as Error).message}` },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    )
  }
}
