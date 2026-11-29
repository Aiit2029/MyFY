import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  auditProductQuality,
  EnrichableProduct,
  generateCatalogEnrichmentProposal,
} from "../../../../../ai/catalog-enrichment"

const PRODUCT_FIELDS = [
  "id",
  "handle",
  "title",
  "status",
  "description",
  "thumbnail",
  "metadata",
  "images.url",
  "images.metadata",
  "variants.id",
  "variants.title",
  "variants.sku",
  "variants.manage_inventory",
  "variants.prices.amount",
  "variants.prices.currency_code",
]

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: PRODUCT_FIELDS,
    pagination: { skip: 0, take: 100, order: { created_at: "DESC" } },
  })

  const items = (data as EnrichableProduct[]).map((p) => {
    const issues = auditProductQuality(p)
    return {
      id: p.id,
      handle: p.handle,
      title: p.title,
      status: p.status ?? "draft",
      thumbnail: p.thumbnail ?? null,
      variant_count: p.variants?.length ?? 0,
      seo_title: typeof p.metadata?.seo_title === "string" ? p.metadata.seo_title : "",
      seo_description: typeof p.metadata?.seo_description === "string" ? p.metadata.seo_description : "",
      issues,
    }
  })

  res.json({ products: items })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const body = (req.body ?? {}) as { product_id?: string }
  if (!body.product_id) {
    res.status(400).json({ message: "product_id is required" })
    return
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: PRODUCT_FIELDS,
    filters: { id: body.product_id },
  })
  const product = data[0] as EnrichableProduct | undefined
  if (!product) {
    res.status(404).json({ message: "Product not found" })
    return
  }

  const proposal = await generateCatalogEnrichmentProposal(product)
  res.json(proposal)
}
