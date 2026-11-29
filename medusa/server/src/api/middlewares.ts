import { authenticate, defineMiddlewares, AuthenticatedMedusaRequest, MedusaResponse, MedusaNextFunction } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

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
