import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { CatalogCard, runShoppingAgent } from "../../../../ai/shopping-agent"
import { DEFAULT_STORE_POLICIES, MemoryRagStore, PgRagStore, buildPolicyDocuments, buildProductDocuments } from "../../../../ai/rag"
import { embedTexts, resolveAiConfig } from "../../../../ai/llm"

const RATE_WINDOW_MS = 60_000
const RATE_LIMIT = 20
const buckets = new Map<string, { count: number; resetAt: number }>()

function checkRate(ip: string): boolean {
  const now = Date.now()
  if (buckets.size > 500) {
    for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k)
  }
  const cur = buckets.get(ip)
  if (!cur || cur.resetAt <= now) {
    buckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS })
    return true
  }
  if (cur.count >= RATE_LIMIT) return false
  cur.count++
  return true
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const ip = String(req.headers["x-forwarded-for"] || req.ip || "unknown").split(",")[0].trim()
  if (!checkRate(ip)) {
    res.status(429).json({ message: "Too many AI chat requests. Please wait a moment." })
    return
  }

  const body = (req.body ?? {}) as {
    message?: string
    history?: { role: "user" | "assistant"; content: string }[]
    country_code?: string
  }
  const message = typeof body.message === "string" ? body.message.trim() : ""
  if (!message) {
    res.status(400).json({ message: "message is required" })
    return
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const publishable = (req as unknown as { publishable_key_context?: { sales_channel_ids?: string[] } })
    .publishable_key_context
  const salesChannelId = publishable?.sales_channel_ids?.[0]
  const customerId = req.auth_context?.actor_id ?? null
  const countryCode = (body.country_code || "us").toLowerCase()

  const pgStore = new PgRagStore()

  // Search published products strictly scoped to the publishable API key's sales channel
  const searchCatalog = async (params: {
    query: string
    maxPrice?: number
    salesChannelId?: string
    countryCode?: string
    limit?: number
  }): Promise<CatalogCard[]> => {
    const { data } = await query.graph({
      entity: "product",
      fields: [
        "id",
        "title",
        "handle",
        "thumbnail",
        "status",
        "description",
        "sales_channels.id",
        "variants.id",
        "variants.title",
        "variants.prices.amount",
        "variants.prices.currency_code",
      ],
      filters: { status: "published" },
      pagination: { skip: 0, take: 100 },
    })

    const tokens = params.query
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2)

    const scored: { score: number; card: CatalogCard }[] = []
    for (const p of data as any[]) {
      const chIds: string[] = (p.sales_channels ?? []).map((c: { id: string }) => c.id)
      if (params.salesChannelId && !chIds.includes(params.salesChannelId)) continue

      const variants = (p.variants ?? []) as any[]
      const chosen = variants
        .map((v) => {
          const usd = v.prices?.find((pr: any) => pr.currency_code === "usd") ?? v.prices?.[0]
          return { v, amount: usd ? Number(usd.amount) : null, currency: usd?.currency_code ?? "usd" }
        })
        .filter((x) => params.maxPrice == null || x.amount == null || x.amount <= params.maxPrice)
        .sort((a, b) => (a.amount ?? 1e9) - (b.amount ?? 1e9))[0]

      if (!chosen) continue
      const haystack = `${p.title ?? ""} ${p.handle ?? ""} ${p.description ?? ""}`.toLowerCase()
      let score = tokens.reduce((acc, tok) => acc + (haystack.includes(tok) ? 2 : 0), 0)
      if (params.maxPrice != null && chosen.amount != null && chosen.amount <= params.maxPrice) score += 1
      if (!tokens.length) score = 1

      scored.push({
        score,
        card: {
          product_id: p.id,
          title: p.title,
          handle: p.handle,
          thumbnail: p.thumbnail ?? null,
          variant_id: chosen.v.id,
          variant_title: chosen.v.title ?? "Default",
          price: chosen.amount,
          currency_code: chosen.currency,
          product_url: `/${countryCode}/products/${p.handle}`,
          buy_url: `/buy/${chosen.v.id}:1?context/address_country=${countryCode.toUpperCase()}`,
        },
      })
    }

    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, params.limit ?? 4)
      .map((s) => s.card)
  }

  // Fallback ephemeral RAG index if pgvector table is empty on a fresh preview DB
  const ragStore = {
    upsert: pgStore.upsert.bind(pgStore),
    getPolicyChunks: async (path: string, opts: { salesChannelId?: string }) => {
      try {
        const hits = await pgStore.getPolicyChunks(path, opts)
        if (hits.length) return hits
      } catch {}
      return buildPolicyDocuments(DEFAULT_STORE_POLICIES)
        .filter((chunk) => chunk.url_path === path)
        .map((chunk) => ({ chunk, vector_score: 0, lexical_score: 0, rrf_score: 0 }))
    },
    search: async (q: string, opts: { salesChannelId?: string; topK?: number }) => {
      try {
        const hits = await pgStore.search(q, opts)
        if (hits.length) return hits
      } catch {}
      const mem = new MemoryRagStore()
      const docs = [...buildPolicyDocuments(DEFAULT_STORE_POLICIES)]
      const { data } = await query.graph({
        entity: "product",
        fields: ["id", "title", "handle", "description", "status", "sales_channels.id", "variants.id", "variants.title"],
        filters: { status: "published" },
        pagination: { skip: 0, take: 50 },
      })
      for (const p of data as any[]) {
        const chIds = (p.sales_channels ?? []).map((c: { id: string }) => c.id)
        docs.push(
          ...buildProductDocuments({
            id: p.id,
            handle: p.handle,
            title: p.title,
            description: p.description,
            sales_channel_ids: chIds.length ? chIds : ["*"],
            variants: p.variants ?? [],
          })
        )
      }
      const cfg = resolveAiConfig()
      const { vectors } = await embedTexts(docs.map((d) => `${d.title}\n${d.content}`), { ...cfg, embeddingProvider: "mock" })
      await mem.upsert(docs.map((d, i) => ({ ...d, embedding: vectors[i] })))
      return mem.search(q, { ...opts, config: { ...cfg, embeddingProvider: "mock" } })
    },
  }

  const listCustomerOrders = async (cid: string) => {
    const { data } = await query.graph({
      entity: "order",
      fields: ["id", "display_id", "status", "total", "currency_code", "created_at", "customer_id"],
      filters: { customer_id: cid },
      pagination: { skip: 0, take: 10, order: { created_at: "DESC" } },
    })
    return (data as any[]).map((o) => ({
      id: o.id,
      display_id: o.display_id ?? o.id,
      status: o.status ?? "pending",
      total: Number(o.total ?? 0),
      currency_code: o.currency_code ?? "usd",
      created_at: new Date(o.created_at).toISOString(),
    }))
  }

  const result = await runShoppingAgent(
    {
      message,
      history: Array.isArray(body.history) ? body.history : [],
      salesChannelId,
      countryCode,
      customerId,
    },
    { ragStore, searchCatalog, listCustomerOrders }
  )

  res.json(result)
}
