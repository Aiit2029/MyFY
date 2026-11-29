import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

export default async function orderPlacedEmailHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  if (!process.env.MAILPIT_HOST) return
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: orders } = await query.graph({
      entity: "order",
      fields: ["id", "display_id", "email", "currency_code", "total", "items.title", "items.quantity"],
      filters: { id: data.id },
    })
    const order = orders[0] as unknown as
      | {
          id: string
          display_id?: string | number | null
          email?: string | null
          currency_code?: string | null
          total?: number | string | null
          items?: { title?: string | null; quantity?: number | null }[]
        }
      | undefined
    if (!order?.email) return

    const notifications = container.resolve(Modules.NOTIFICATION)
    await notifications.createNotifications({
      to: order.email,
      channel: "email",
      template: "order-confirmation",
      data: {
        order_id: order.id,
        display_id: order.display_id ?? order.id,
        total: order.total ?? 0,
        currency_code: order.currency_code ?? "usd",
        items: order.items ?? [],
      },
    })
  } catch (err) {
    logger.warn(`Order confirmation email skipped for ${data.id}: ${(err as Error).message}`)
  }
}

export const config: SubscriberConfig = {
  event: "order.placed",
}
