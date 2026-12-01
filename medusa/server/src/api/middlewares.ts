import { authenticate, defineMiddlewares, AuthenticatedMedusaRequest, MedusaRequest, MedusaResponse, MedusaNextFunction } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { isCheckoutPaused } from "../checkout/availability"

function rejectCheckout(res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  res.status(503).json({ code: "checkout_paused", message: "Checkout is paused." })
}

function paymentWrite(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  if (isCheckoutPaused()) return rejectCheckout(res)
  next()
}

async function completeOpenCart(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  if (isCheckoutPaused()) {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: req.params.id } })
    if (!data[0]?.order_id) return rejectCheckout(res)
  }
  next()
}

// Parse application/x-www-form-urlencoded bodies sent by Alipay OpenAPI async notifications
function alipayFormParser(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const ct = String(req.headers["content-type"] || "").toLowerCase()
  if (!ct.includes("application/x-www-form-urlencoded")) {
    res.status(415).type("text/plain").send("failure")
    return
  }
  if (req.body && typeof req.body === "object" && Object.keys(req.body as Record<string, unknown>).length > 0) {
    next()
    return
  }
  const chunks: Buffer[] = []
  let bytes = 0
  req.on("data", (chunk: Buffer) => {
    bytes += chunk.length
    if (bytes <= 65536) chunks.push(chunk)
    else if (!res.headersSent) res.status(413).type("text/plain").send("failure")
  })
  req.on("end", () => {
    if (res.headersSent) return
    const raw = Buffer.concat(chunks).toString("utf8")
    const parsed: Record<string, string> = Object.create(null)
    for (const [key, value] of new URLSearchParams(raw)) {
      if (Object.prototype.hasOwnProperty.call(parsed, key)) { res.status(400).type("text/plain").send("failure"); return }
      parsed[key] = value
    }
    ;(req as unknown as { body: Record<string, string>; rawBody: string }).body = parsed
    ;(req as unknown as { rawBody: string }).rawBody = raw
    next()
  })
  req.on("error", () => { if (!res.headersSent) res.status(400).type("text/plain").send("failure") })
}

// Core GET /store/orders/:id otherwise treats knowledge of the ID as authorization.
async function orderOwner(req: AuthenticatedMedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ["id", "email", "customer_id", "customer.has_account"], filters: { id: req.params.id } })
  const order = data[0]
  const actor = req.auth_context?.actor_id
  const email = req.headers["x-order-email"]
  const allowed = order && (actor
    ? actor === order.customer_id
    : !order.customer?.has_account && typeof email === "string" && email === order.email)
  if (!allowed) {
    res.status(404).json({ message: "Order not found" })
    return
  }
  res.setHeader("Cache-Control", "private, no-store")
  next()
}

export default defineMiddlewares({
  routes: [
    {
      matcher: "/store/payment-providers", method: "GET",
      middlewares: [(req, res, next) => {
        if (!isCheckoutPaused()) return next()
        res.setHeader("Cache-Control", "private, no-store")
        res.json({ payment_providers: [], count: 0, offset: 0, limit: 0 })
      }],
    },
    { matcher: "/store/payment-collections", method: "POST", middlewares: [paymentWrite] },
    { matcher: "/store/payment-collections/:id/payment-sessions", method: "POST", middlewares: [paymentWrite] },
    { matcher: "/store/payment-collections/:id/payment-sessions/:session_id", method: "POST", middlewares: [paymentWrite] },
    { matcher: "/store/carts/:id/complete", method: "POST", middlewares: [completeOpenCart] },
    {
      matcher: "/alipay/notify",
      method: "POST",
      bodyParser: false,
      middlewares: [alipayFormParser],
    },
    {
      matcher: "/store/orders/:id",
      method: "GET",
      middlewares: [authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true }), orderOwner],
    },
    {
      matcher: "/store/myfy/chat",
      method: "POST",
      middlewares: [authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true })],
    },
  ],
})
