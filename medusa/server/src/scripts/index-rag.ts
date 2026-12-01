import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { embedTexts, resolveAiConfig } from "../ai/llm"
import {
  buildPolicyDocuments,
  buildProductDocuments,
  DEFAULT_STORE_POLICIES,
  PgRagStore,
  RagChunk,
} from "../ai/rag"

export default async function indexRag({ container }: ExecArgs) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const config = resolveAiConfig()
  const store = new PgRagStore()

  const rawDocs: Omit<RagChunk, "embedding">[] = [...buildPolicyDocuments(DEFAULT_STORE_POLICIES)]

  for (let skip = 0; ; skip += 100) {
    const { data } = await query.graph({
      entity: "product",
      fields: [
        "id",
        "handle",
        "title",
        "status",
        "description",
        "sales_channels.id",
        "variants.id",
        "variants.title",
        "variants.sku",
        "variants.prices.amount",
        "variants.prices.currency_code",
      ],
      filters: { status: "published" },
      pagination: { skip, take: 100 },
    })

    for (const row of data as any[]) {
      const channels = (row.sales_channels ?? []).map((c: { id: string }) => c.id).filter(Boolean)
      const variants = (row.variants ?? []).map((v: any) => ({
        id: v.id,
        title: v.title,
        sku: v.sku,
        price: v.prices?.[0]?.amount ?? null,
        currency_code: v.prices?.[0]?.currency_code ?? "usd",
      }))
      rawDocs.push(
        ...buildProductDocuments({
          id: row.id,
          handle: row.handle,
          title: row.title,
          description: row.description,
          sales_channel_ids: channels.length ? channels : ["*"],
          variants,
        })
      )
    }
    if (data.length < 100) break
  }

  const batchSize = 32
  let indexed = 0
  for (let i = 0; i < rawDocs.length; i += batchSize) {
    const slice = rawDocs.slice(i, i + batchSize)
    const { vectors } = await embedTexts(
      slice.map((d) => `${d.title}\n${d.content}`),
      config
    )
    const chunks: RagChunk[] = slice.map((d, idx) => ({ ...d, embedding: vectors[idx] }))
    indexed += await store.upsert(chunks)
  }

  const correctedProducts = new Map<string, string[]>()
  for (const document of rawDocs) {
    if (document.metadata.description_correction !== "torvella-integrated-led") continue
    const ids = correctedProducts.get(document.source_id) ?? []
    ids.push(document.id)
    correctedProducts.set(document.source_id, ids)
  }
  for (const [sourceId, currentIds] of correctedProducts) {
    await store.pruneProductChunks(sourceId, currentIds)
  }

  console.log(
    JSON.stringify({
      status: "ok",
      indexed_chunks: indexed,
      embedding_provider: config.embeddingProvider,
      embedding_model: config.embeddingModel,
    })
  )
}
