import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import {
  createShippingOptionsWorkflow,
  deleteShippingOptionsWorkflow,
  updateProductsWorkflow,
  updateRegionsWorkflow,
} from "@medusajs/medusa/core-flows"

function normalizeToken(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "")
}

function matchVariantImages(
  optionValues: Record<string, string>,
  productImages: { url: string; metadata?: Record<string, unknown> | null }[]
): string[] {
  if (!productImages.length) return []
  const colorVal =
    optionValues.Color ||
    optionValues.Colour ||
    optionValues.Finish ||
    optionValues.Style ||
    ""
  if (!colorVal) return []

  const normColor = normalizeToken(colorVal)
  const words = colorVal
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3)

  const exact: string[] = []
  const partial: string[] = []

  for (const img of productImages) {
    const filename = img.url.split("/").pop()?.split("?")[0] || ""
    const alt = typeof img.metadata?.alt === "string" ? img.metadata.alt : ""
    const hayNorm = normalizeToken(`${filename} ${alt}`)
    if (normColor && hayNorm.includes(normColor)) {
      exact.push(img.url)
    } else if (words.length >= 2 && words.every((w) => hayNorm.includes(w))) {
      partial.push(img.url)
    }
  }

  return exact.length ? exact : partial
}

/**
 * Post-import commercial readiness script for Forlz North (TEST Shop A):
 * 1. Publishes all imported Shopify products in TEST Shop A & links default shipping profile
 * 2. Adds EUR pricing (USD * 0.92) alongside USD so EU region works seamlessly
 * 3. Ensures variants are immediately purchasable (manage_inventory: false) & wires Color->Image mapping
 * 4. Detaches legacy TEST placeholder products from TEST Shop A (preserving Shop B)
 * 5. Populates Forlz North region policy metadata & clean shipping methods
 */
export default async function publishNorthCatalog({ container }: ExecArgs) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const channels = container.resolve(Modules.SALES_CHANNEL)
  const fulfillment = container.resolve(Modules.FULFILLMENT)
  const regionModule = container.resolve(Modules.REGION)

  const [shopA] = await channels.listSalesChannels({ name: "TEST Shop A" })
  const [shopB] = await channels.listSalesChannels({ name: "TEST Shop B" })
  if (!shopA) throw new Error("Sales channel 'TEST Shop A' not found")

  const [profile] = await fulfillment.listShippingProfiles({ type: "default" })
  if (!profile) throw new Error("Default shipping profile not found")

  // 1. Update US & EU regions with complete Forlz North policy metadata
  const regions = await regionModule.listRegions({}, { take: null })
  for (const r of regions) {
    const isUs = r.currency_code === "usd"
    await updateRegionsWorkflow(container).run({
      input: {
        selector: { id: r.id },
        update: {
          metadata: {
            ...(r.metadata ?? {}),
            return_window_days: 30,
            free_returns: false,
            shipping_rate: 0,
            free_shipping_threshold: 50,
            handling_days_min: 3,
            handling_days_max: 5,
            transit_days_min: isUs ? 7 : 5,
            transit_days_max: isUs ? 14 : 12,
            warranty_years: 2,
          },
        },
      },
    })
  }

  // 2. Remove legacy TEST flat-rate shipping options & ensure clean production options exist
  const existingOptions = await fulfillment.listShippingOptions({}, { take: 100 })
  const testOptionIds = existingOptions
    .filter((o) => /\bTEST\b/i.test(o.name ?? ""))
    .map((o) => o.id)
  if (testOptionIds.length) {
    await deleteShippingOptionsWorkflow(container).run({
      input: { ids: testOptionIds },
    })
  }

  const [deliverySet] = await fulfillment.listFulfillmentSets(
    { name: "TEST Delivery" },
    { relations: ["service_zones"] }
  )
  if (deliverySet) {
    for (const r of regions) {
      const zone = deliverySet.service_zones?.find((z) => z.name === r.name)
      if (!zone) continue
      const stdName = `Free Standard Insured Shipping (${r.currency_code.toUpperCase()})`
      if (!(await fulfillment.listShippingOptions({ name: stdName })).length) {
        await createShippingOptionsWorkflow(container).run({
          input: [
            {
              name: stdName,
              price_type: "flat",
              provider_id: "manual_manual",
              service_zone_id: zone.id,
              shipping_profile_id: profile.id,
              type: {
                label: "Free Standard Insured Shipping (7–14 business days)",
                description: "Free insured architectural lighting delivery on orders over $50 / €50",
                code: `forlz-std-${r.currency_code}`,
              },
              prices: [
                { currency_code: r.currency_code, amount: 0 },
                { region_id: r.id, amount: 0 },
              ],
              rules: [
                { attribute: "enabled_in_store", value: "true", operator: "eq" },
                { attribute: "is_return", value: "false", operator: "eq" },
              ],
            },
          ],
        })
      }

      const expName = `UPS / DHL Priority Express (${r.currency_code.toUpperCase()})`
      if (!(await fulfillment.listShippingOptions({ name: expName })).length) {
        await createShippingOptionsWorkflow(container).run({
          input: [
            {
              name: expName,
              price_type: "flat",
              provider_id: "manual_manual",
              service_zone_id: zone.id,
              shipping_profile_id: profile.id,
              type: {
                label: "UPS / DHL Priority Express (3–7 business days)",
                description: "Expedited international air freight with full tracking",
                code: `forlz-exp-${r.currency_code}`,
              },
              prices: [
                { currency_code: r.currency_code, amount: 20 },
                { region_id: r.id, amount: 20 },
              ],
              rules: [
                { attribute: "enabled_in_store", value: "true", operator: "eq" },
                { attribute: "is_return", value: "false", operator: "eq" },
              ],
            },
          ],
        })
      }
    }
  }

  // 3. Load all products with images, variants, prices, sales_channels
  const { data: allProducts } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "handle",
      "title",
      "status",
      "metadata",
      "images.id",
      "images.url",
      "images.metadata",
      "sales_channels.id",
      "variants.id",
      "variants.title",
      "variants.sku",
      "variants.metadata",
      "variants.manage_inventory",
      "variants.prices.amount",
      "variants.prices.currency_code",
      "variants.options.value",
      "variants.options.option.title",
    ],
    pagination: { skip: 0, take: 200 },
  })

  let publishedCount = 0
  let variantImagesMapped = 0
  let detachedTestCount = 0

  for (const p of allProducts as any[]) {
    const channelIds: string[] = (p.sales_channels ?? []).map((c: { id: string }) => c.id)

    // Remove legacy TEST placeholder products from Shop A so Forlz North shows pure lighting catalog
    if (p.handle === "test-shop-a-only" || p.handle === "test-shared") {
      if (channelIds.includes(shopA.id)) {
        const nextChannels = p.handle === "test-shared" && shopB ? [{ id: shopB.id }] : []
        await updateProductsWorkflow(container).run({
          input: {
            products: [
              {
                id: p.id,
                sales_channels: nextChannels,
                ...(p.handle === "test-shop-a-only" ? { status: ProductStatus.DRAFT } : {}),
              },
            ],
          },
        })
        detachedTestCount++
      }
      continue
    }

    // Only process imported Shopify products linked to Shop A
    if (!p.metadata?.myfy_import || !channelIds.includes(shopA.id)) continue

    const productImages = (p.images ?? []) as { url: string; metadata?: Record<string, unknown> | null }[]
    const updatedVariants = (p.variants ?? []).map((v: any) => {
      const existingPrices = (v.prices ?? []) as { amount: number; currency_code: string }[]
      const usdPrice = existingPrices.find((pr) => pr.currency_code === "usd")
      const hasEur = existingPrices.some((pr) => pr.currency_code === "eur")
      const nextPrices = existingPrices.map((pr) => ({
        currency_code: pr.currency_code,
        amount: Number(pr.amount),
      }))
      if (usdPrice && !hasEur) {
        nextPrices.push({
          currency_code: "eur",
          amount: Math.max(1, Math.round(Number(usdPrice.amount) * 0.92 * 100) / 100),
        })
      }

      const optMap: Record<string, string> = {}
      for (const opt of v.options ?? []) {
        if (opt?.option?.title && opt?.value) {
          optMap[opt.option.title] = opt.value
        }
      }
      const matchedImgs = matchVariantImages(optMap, productImages)
      if (matchedImgs.length) variantImagesMapped++

      return {
        id: v.id,
        manage_inventory: false,
        allow_backorder: true,
        prices: nextPrices,
        metadata: {
          ...(v.metadata ?? {}),
          myfy_import: {
            ...(v.metadata?.myfy_import ?? {}),
            ...(matchedImgs.length ? { image_urls: matchedImgs } : {}),
          },
        },
      }
    })

    await updateProductsWorkflow(container).run({
      input: {
        products: [
          {
            id: p.id,
            status: ProductStatus.PUBLISHED,
            shipping_profile_id: profile.id,
            variants: updatedVariants,
          },
        ],
      },
    })
    publishedCount++
  }

  console.log(
    JSON.stringify({
      status: "ok",
      published_products: publishedCount,
      variant_images_mapped: variantImagesMapped,
      detached_test_products: detachedTestCount,
    })
  )
}
