import { ExecArgs } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { createPromotionsWorkflow } from "@medusajs/medusa/core-flows"

// Serial, additive TEST seed. Existing promotions are preserved, not reset.
export default async function seed({ container }: ExecArgs) {
  const promotions = container.resolve(Modules.PROMOTION)
  const channels = container.resolve(Modules.SALES_CHANNEL)
  const [shop] = await channels.listSalesChannels({ name: "TEST Shop A" })
  if (!shop) throw new Error("Run seed first: TEST Shop A is required")
  const definitions = [
    { code: "TEST10", value: 10, type: "percentage" as const, rules: [] },
    { code: "TEST5OFF50", value: 5, type: "fixed" as const,
      rules: [{ attribute: "item_subtotal", operator: "gte" as const, values: ["50"] }] },
    { code: "TESTSHOPA", value: 10, type: "percentage" as const,
      rules: [{ attribute: "sales_channel_id", operator: "eq" as const, values: [shop.id] }] },
  ]
  for (const { code, value, type, rules } of definitions) {
    const existing = await promotions.listPromotions({ code })
    if (existing.length) {
      console.log(`${code}: exists (preserved)`)
      continue
    }
    await createPromotionsWorkflow(container).run({ input: { promotionsData: [{
      code, type: "standard", status: "active", is_automatic: false, rules,
      application_method: { type, value, currency_code: "usd", target_type: "items", allocation: "across" },
    }] } })
    console.log(`${code}: created`)
  }
}
