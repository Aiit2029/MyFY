import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { aggregate, filters, Order } from "../../../../../analytics"
import { paymentStatus } from "../../../../../analytics/payment-status"
import { runAnalyticsCopilot } from "../../../../../ai/analytics-copilot"

export async function queryAnalyticsSnapshot(
  scope: MedusaRequest["scope"],
  rawParams: Record<string, unknown>
) {
  const f = filters(rawParams, process.env.MYFY_ANALYTICS_TZ)
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  if (f.sales_channel_id) {
    const { data } = await query.graph({
      entity: "sales_channel",
      fields: ["id"],
      filters: { id: f.sales_channel_id },
    })
    if (!data.length) throw new Error("Unknown sales_channel_id")
  }
  const orders: Order[] = []
  for (let skip = 0; ; skip += 500) {
    const { data } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "status",
        "is_draft_order",
        "currency_code",
        "created_at",
        "sales_channel_id",
        "item_subtotal",
        "discount_total",
        "shipping_total",
        "tax_total",
        "total",
        "raw_total",
        "raw_item_subtotal",
        "raw_discount_total",
        "raw_shipping_total",
        "raw_tax_total",
        "items.raw_subtotal",
        "items.id",
        "items.quantity",
        "items.subtotal",
        "items.product_id",
        "items.product_title",
        "items.title",
        "items.variant_id",
        "items.variant_title",
        "items.variant_sku",
        "payment_collections.status",
        "payment_collections.amount",
        "payment_collections.captured_amount",
        "payment_collections.refunded_amount",
      ],
      filters: {
        created_at: { $gte: f.start, $lt: f.end },
        status: { $nin: ["canceled", "draft"] },
        is_draft_order: false,
        ...(f.sales_channel_id ? { sales_channel_id: f.sales_channel_id } : {}),
        ...(f.currency_code ? { currency_code: f.currency_code } : {}),
      },
      pagination: { skip, take: 500, order: { id: "ASC" } },
    })
    for (const row of data) {
      const r = row as any
      for (const k of ["total", "item_subtotal", "discount_total", "shipping_total", "tax_total"]) {
        r[k] = r["raw_" + k]?.value ?? r[k]
      }
      for (const item of r.items) item.subtotal = item.raw_subtotal?.value ?? item.subtotal
      orders.push({ ...r, created_at: new Date(r.created_at).toISOString(), payment_status: paymentStatus(r) } as Order)
    }
    if (data.length < 500) break
  }
  return aggregate(orders, f)
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const body = (req.body ?? {}) as Record<string, string | undefined>
  const question = (body.question || "").trim()
  if (!question) {
    res.status(400).json({ message: "question is required" })
    return
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  try {
    const result = await runAnalyticsCopilot(
      {
        question,
        from: body.from,
        to: body.to,
        tz: body.tz,
        sales_channel_id: body.sales_channel_id,
        currency_code: body.currency_code,
      },
      {
        listSalesChannels: async () => {
          const { data } = await query.graph({ entity: "sales_channel", fields: ["id", "name"] })
          return data as { id: string; name: string }[]
        },
        runAnalytics: (params) => queryAnalyticsSnapshot(req.scope, params),
      }
    )
    res.json(result)
  } catch (err) {
    res.status(400).json({ message: (err as Error).message })
  }
}
