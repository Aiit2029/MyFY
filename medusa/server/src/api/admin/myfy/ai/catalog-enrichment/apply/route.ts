import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { recordAiTrace } from "../../../../../../ai/trace"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const started = Date.now()
  const body = (req.body ?? {}) as {
    product_id?: string
    seo_title?: string
    seo_description?: string
    highlights?: string[]
    specs?: { key: string; value: string }[]
    image_alts?: Record<string, string>
    publish?: boolean
  }

  if (!body.product_id) {
    res.status(400).json({ message: "product_id is required" })
    return
  }
  const seoTitle = (body.seo_title || "").replace(/\s+/g, " ").trim()
  const seoDescription = (body.seo_description || "").replace(/\s+/g, " ").trim()
  if (!seoTitle || seoTitle.length > 120) {
    res.status(400).json({ message: "seo_title is required and must be <= 120 chars" })
    return
  }
  if (!seoDescription || seoDescription.length > 160) {
    res.status(400).json({ message: "seo_description is required and must be <= 160 chars" })
    return
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "handle", "status", "metadata"],
    filters: { id: body.product_id },
  })
  const existing = data[0] as { id: string; handle: string; status?: string; metadata?: Record<string, any> } | undefined
  if (!existing) {
    res.status(404).json({ message: "Product not found" })
    return
  }

  const prevMeta = existing.metadata ?? {}
  const prevImport = prevMeta.myfy_import ?? {}
  const prevFlags: string[] = Array.isArray(prevImport.review_flags) ? prevImport.review_flags : []
  const cleanedFlags = prevFlags.filter((f) => f !== "missing_seo_title" && f !== "missing_seo_description")

  const nextMetadata = {
    ...prevMeta,
    seo_title: seoTitle,
    seo_description: seoDescription,
    ...(Array.isArray(body.highlights) ? { myfy_ai_highlights: body.highlights.slice(0, 6) } : {}),
    ...(Array.isArray(body.specs) ? { myfy_ai_specs: body.specs.slice(0, 8) } : {}),
    myfy_ai_enriched_at: new Date().toISOString(),
    myfy_import: {
      ...prevImport,
      state: "approved",
      review_flags: cleanedFlags,
      image_alt: {
        ...(prevImport.image_alt ?? {}),
        ...(body.image_alts ?? {}),
      },
    },
  }

  await updateProductsWorkflow(req.scope).run({
    input: {
      products: [
        {
          id: existing.id,
          metadata: nextMetadata,
          ...(body.publish ? { status: "published" as const } : {}),
        },
      ],
    },
  })

  const trace = await recordAiTrace({
    agent: "catalog_enrichment",
    sales_channel_id: null,
    provider: "hitl-operator",
    model: "human-approval",
    input: `approve ${existing.handle} (publish=${!!body.publish})`,
    output: `Applied SEO title (${seoTitle.length} chars) and description (${seoDescription.length} chars)`,
    retrieval_hits: [],
    tool_calls: [
      {
        name: "hitl_approve_product_enrichment",
        args_summary: `product:${existing.handle},publish:${!!body.publish}`,
        ok: true,
        duration_ms: Date.now() - started,
      },
    ],
    guardrail_events: [],
    prompt_tokens: 0,
    completion_tokens: 0,
    total_tokens: 0,
    latency_ms: Date.now() - started,
    status: "ok",
  })

  res.json({
    ok: true,
    product_id: existing.id,
    status: body.publish ? "published" : existing.status ?? "draft",
    trace_id: trace.id,
  })
}
