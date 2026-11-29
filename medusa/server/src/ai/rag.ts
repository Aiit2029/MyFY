import { createHash } from "node:crypto"
import { AiConfig, embedTexts, resolveAiConfig } from "./llm"

export interface RagChunk {
  id: string
  source_type: "product" | "policy"
  source_id: string
  handle: string
  title: string
  sales_channel_ids: string[]
  url_path: string
  content: string
  metadata: Record<string, unknown>
  embedding: number[]
}

export interface RagSearchHit {
  chunk: Omit<RagChunk, "embedding">
  vector_score: number
  lexical_score: number
  rrf_score: number
}

export function stripHtmlStructured(html: string): string {
  if (!html) return ""
  return html
    .replace(/<(script|style|svg|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|h1|h2|h3|h4|li|tr|dd|section|article|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<(dt|th)\b[^>]*>/gi, "\n")
    .replace(/<\/(dt|th)>/gi, "")
    .replace(/<(dd|td)\b[^>]*>/gi, ": ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export function splitTextChunks(text: string, maxChars = 650, overlap = 80): string[] {
  const clean = text.trim()
  if (!clean) return []
  if (clean.length <= maxChars) return [clean]

  const paragraphs = clean.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
  const chunks: string[] = []
  let current = ""

  for (const para of paragraphs) {
    if (para.length > maxChars) {
      if (current) {
        chunks.push(current.trim())
        current = ""
      }
      for (let i = 0; i < para.length; i += maxChars - overlap) {
        const slice = para.slice(i, i + maxChars).trim()
        if (slice) chunks.push(slice)
      }
      continue
    }
    if ((current + "\n\n" + para).length > maxChars && current) {
      chunks.push(current.trim())
      const tail = current.slice(-overlap).trim()
      current = tail ? `${tail}\n${para}` : para
    } else {
      current = current ? `${current}\n\n${para}` : para
    }
  }
  if (current.trim()) chunks.push(current.trim())
  return chunks
}

export interface IndexableProduct {
  id: string
  handle: string
  title: string
  description?: string | null
  sales_channel_ids: string[]
  variants?: { id: string; title?: string | null; sku?: string | null; price?: number | null; currency_code?: string | null }[]
}

export function buildProductDocuments(product: IndexableProduct): Omit<RagChunk, "embedding">[] {
  const variantLines = (product.variants ?? []).slice(0, 20).map((v) => {
    const price = v.price != null ? `${v.price} ${(v.currency_code || "USD").toUpperCase()}` : ""
    return `- ${v.title || "Default"}${v.sku ? ` (SKU: ${v.sku})` : ""}${price ? `: ${price}` : ""} [variant_id: ${v.id}]`
  })
  const header = `Product: ${product.title}\nHandle: ${product.handle}${
    variantLines.length ? `\nVariants & Prices:\n${variantLines.join("\n")}` : ""
  }`
  const body = stripHtmlStructured(product.description ?? "")
  const pieces = splitTextChunks(body ? `${header}\n\n${body}` : header, 700, 90)
  return pieces.map((content, idx) => ({
    id: `prod_${createHash("sha256").update(`${product.id}:${idx}`).digest("hex").slice(0, 20)}`,
    source_type: "product" as const,
    source_id: product.id,
    handle: product.handle,
    title: product.title,
    sales_channel_ids: product.sales_channel_ids,
    url_path: `/products/${product.handle}`,
    content,
    metadata: { chunk_index: idx, variant_count: product.variants?.length ?? 0 },
  }))
}

export function buildPolicyDocuments(policies: { id: string; title: string; url_path: string; content: string }[]): Omit<RagChunk, "embedding">[] {
  return policies.flatMap((p) =>
    splitTextChunks(`${p.title}\n\n${p.content}`, 700, 80).map((content, idx) => ({
      id: `pol_${createHash("sha256").update(`${p.id}:${idx}`).digest("hex").slice(0, 20)}`,
      source_type: "policy" as const,
      source_id: p.id,
      handle: p.id,
      title: p.title,
      sales_channel_ids: ["*"],
      url_path: p.url_path,
      content,
      metadata: { chunk_index: idx },
    }))
  )
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length)
  if (!len) return 0
  let dot = 0
  let magA = 0
  let magB = 0
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i]
    magA += a[i] * a[i]
    magB += b[i] * b[i]
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB)
  return denom > 0 ? dot / denom : 0
}

export function lexicalOverlapScore(query: string, text: string): number {
  const tokenize = (s: string) => {
    const clean = s.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ").trim()
    const out = new Set<string>()
    for (const w of clean.split(/\s+/).filter(Boolean)) {
      out.add(w)
      if (/[\u4e00-\u9fff]/.test(w)) {
        for (let i = 0; i < w.length; i++) out.add(w[i])
        for (let i = 0; i < w.length - 1; i++) out.add(w.slice(i, i + 2))
      }
    }
    return out
  }
  const qTokens = tokenize(query)
  if (!qTokens.size) return 0
  const tTokens = tokenize(text)
  let hits = 0
  for (const t of qTokens) {
    if (tTokens.has(t)) hits++
  }
  return hits / qTokens.size
}

/**
 * Reciprocal Rank Fusion (RRF) combining dense semantic vector rankings
 * and lexical/trigram rankings into a single calibrated score.
 */
export function fuseHybridResults<T extends { id: string }>(
  vectorRanked: { item: T; score: number }[],
  lexicalRanked: { item: T; score: number }[],
  topK = 5,
  k = 60
): { item: T; vector_score: number; lexical_score: number; rrf_score: number }[] {
  const map = new Map<string, { item: T; vector_score: number; lexical_score: number; rrf_score: number }>()
  vectorRanked.forEach(({ item, score }, idx) => {
    map.set(item.id, {
      item,
      vector_score: Number(score.toFixed(4)),
      lexical_score: 0,
      rrf_score: 1 / (k + idx + 1),
    })
  })
  lexicalRanked.forEach(({ item, score }, idx) => {
    const existing = map.get(item.id)
    const add = 1 / (k + idx + 1)
    if (existing) {
      existing.lexical_score = Number(score.toFixed(4))
      existing.rrf_score += add
    } else {
      map.set(item.id, {
        item,
        vector_score: 0,
        lexical_score: Number(score.toFixed(4)),
        rrf_score: add,
      })
    }
  })
  return [...map.values()]
    .sort((a, b) => b.rrf_score - a.rrf_score)
    .slice(0, topK)
    .map((r) => ({ ...r, rrf_score: Number(r.rrf_score.toFixed(5)) }))
}

export interface RagStore {
  upsert(chunks: RagChunk[]): Promise<number>
  search(query: string, opts: { salesChannelId?: string; topK?: number; config?: AiConfig }): Promise<RagSearchHit[]>
}

export class MemoryRagStore implements RagStore {
  private chunks = new Map<string, RagChunk>()

  async upsert(chunks: RagChunk[]): Promise<number> {
    for (const c of chunks) this.chunks.set(c.id, c)
    return chunks.length
  }

  async search(
    query: string,
    opts: { salesChannelId?: string; topK?: number; config?: AiConfig } = {}
  ): Promise<RagSearchHit[]> {
    const topK = opts.topK ?? 5
    const config = opts.config ?? resolveAiConfig()
    const { vectors } = await embedTexts([query], config)
    const qVec = vectors[0] ?? []

    const eligible = [...this.chunks.values()].filter((c) => {
      if (!opts.salesChannelId) return true
      return c.sales_channel_ids.includes("*") || c.sales_channel_ids.includes(opts.salesChannelId)
    })

    const vectorRanked = eligible
      .map((c) => ({ item: c, score: cosineSimilarity(qVec, c.embedding) }))
      .filter((r) => r.score > 0.01)
      .sort((a, b) => b.score - a.score)
      .slice(0, 20)

    const lexicalRanked = eligible
      .map((c) => ({ item: c, score: lexicalOverlapScore(query, `${c.title} ${c.content}`) }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 20)

    return fuseHybridResults(vectorRanked, lexicalRanked, topK).map((r) => {
      const { embedding: _e, ...rest } = r.item
      void _e
      return {
        chunk: rest,
        vector_score: r.vector_score,
        lexical_score: r.lexical_score,
        rrf_score: r.rrf_score,
      }
    })
  }
}

export class PgRagStore implements RagStore {
  private initialized = false
  private hasPgVector = false

  private async getPool() {
    const connectionString = process.env.DATABASE_URL
    if (!connectionString) throw new Error("DATABASE_URL is required for PgRagStore")
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool } = require("pg") as { Pool: new (cfg: { connectionString: string; max?: number }) => any }
    const g = globalThis as { __myfyAiPgPool?: any }
    if (!g.__myfyAiPgPool) {
      g.__myfyAiPgPool = new Pool({ connectionString, max: 4 })
    }
    if (!this.initialized) {
      try {
        await g.__myfyAiPgPool.query("CREATE EXTENSION IF NOT EXISTS pg_trgm")
      } catch {}
      try {
        await g.__myfyAiPgPool.query("CREATE EXTENSION IF NOT EXISTS vector")
        this.hasPgVector = true
      } catch {
        this.hasPgVector = false
      }
      await g.__myfyAiPgPool.query(`
        CREATE TABLE IF NOT EXISTS myfy_ai_chunks (
          id TEXT PRIMARY KEY,
          source_type TEXT NOT NULL,
          source_id TEXT NOT NULL,
          handle TEXT NOT NULL,
          title TEXT NOT NULL,
          sales_channel_ids TEXT[] NOT NULL DEFAULT ARRAY['*']::TEXT[],
          url_path TEXT NOT NULL,
          content TEXT NOT NULL,
          metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
          embedding DOUBLE PRECISION[] NOT NULL DEFAULT ARRAY[]::DOUBLE PRECISION[],
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_myfy_ai_chunks_trgm ON myfy_ai_chunks USING GIN (content gin_trgm_ops);
        CREATE INDEX IF NOT EXISTS idx_myfy_ai_chunks_channels ON myfy_ai_chunks USING GIN (sales_channel_ids);
      `)
      if (this.hasPgVector) {
        await g.__myfyAiPgPool
          .query(`ALTER TABLE myfy_ai_chunks ADD COLUMN IF NOT EXISTS embedding_vec vector`)
          .catch(() => {
            this.hasPgVector = false
          })
      }
      this.initialized = true
    }
    return g.__myfyAiPgPool
  }

  async upsert(chunks: RagChunk[]): Promise<number> {
    if (!chunks.length) return 0
    const pool = await this.getPool()
    for (const c of chunks) {
      const vecLiteral = `[${c.embedding.join(",")}]`
      if (this.hasPgVector) {
        await pool.query(
          `INSERT INTO myfy_ai_chunks
            (id, source_type, source_id, handle, title, sales_channel_ids, url_path, content, metadata, embedding, embedding_vec, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11::vector,NOW())
           ON CONFLICT (id) DO UPDATE SET
            title = EXCLUDED.title,
            sales_channel_ids = EXCLUDED.sales_channel_ids,
            url_path = EXCLUDED.url_path,
            content = EXCLUDED.content,
            metadata = EXCLUDED.metadata,
            embedding = EXCLUDED.embedding,
            embedding_vec = EXCLUDED.embedding_vec,
            updated_at = NOW()`,
          [
            c.id,
            c.source_type,
            c.source_id,
            c.handle,
            c.title,
            c.sales_channel_ids,
            c.url_path,
            c.content,
            JSON.stringify(c.metadata),
            c.embedding,
            vecLiteral,
          ]
        )
      } else {
        await pool.query(
          `INSERT INTO myfy_ai_chunks
            (id, source_type, source_id, handle, title, sales_channel_ids, url_path, content, metadata, embedding, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,NOW())
           ON CONFLICT (id) DO UPDATE SET
            title = EXCLUDED.title,
            sales_channel_ids = EXCLUDED.sales_channel_ids,
            url_path = EXCLUDED.url_path,
            content = EXCLUDED.content,
            metadata = EXCLUDED.metadata,
            embedding = EXCLUDED.embedding,
            updated_at = NOW()`,
          [
            c.id,
            c.source_type,
            c.source_id,
            c.handle,
            c.title,
            c.sales_channel_ids,
            c.url_path,
            c.content,
            JSON.stringify(c.metadata),
            c.embedding,
          ]
        )
      }
    }
    return chunks.length
  }

  async search(
    query: string,
    opts: { salesChannelId?: string; topK?: number; config?: AiConfig } = {}
  ): Promise<RagSearchHit[]> {
    const pool = await this.getPool()
    const topK = opts.topK ?? 5
    const config = opts.config ?? resolveAiConfig()
    const { vectors } = await embedTexts([query], config)
    const qVec = vectors[0] ?? []
    const channelFilter = opts.salesChannelId
      ? `('*' = ANY(sales_channel_ids) OR $2 = ANY(sales_channel_ids))`
      : `TRUE`

    let vectorRanked: { item: Omit<RagChunk, "embedding">; score: number }[] = []
    if (this.hasPgVector && qVec.length) {
      try {
        const vecLiteral = `[${qVec.join(",")}]`
        const params = opts.salesChannelId ? [vecLiteral, opts.salesChannelId] : [vecLiteral]
        const { rows } = await pool.query(
          `SELECT id, source_type, source_id, handle, title, sales_channel_ids, url_path, content, metadata,
                  1 - (embedding_vec <=> $1::vector) AS score
           FROM myfy_ai_chunks
           WHERE embedding_vec IS NOT NULL AND vector_dims(embedding_vec) = ${qVec.length} AND ${channelFilter}
           ORDER BY embedding_vec <=> $1::vector ASC
           LIMIT 20`,
          params
        )
        vectorRanked = rows.map((r: any) => ({
          item: {
            id: r.id,
            source_type: r.source_type,
            source_id: r.source_id,
            handle: r.handle,
            title: r.title,
            sales_channel_ids: r.sales_channel_ids,
            url_path: r.url_path,
            content: r.content,
            metadata: r.metadata ?? {},
          },
          score: Number(r.score ?? 0),
        }))
      } catch {
        vectorRanked = []
      }
    }

    // Lexical search via pg_trgm similarity + ILIKE boost
    const lexParams = opts.salesChannelId ? [query, opts.salesChannelId] : [query]
    const { rows: lexRows } = await pool.query(
      `SELECT id, source_type, source_id, handle, title, sales_channel_ids, url_path, content, metadata,
              GREATEST(similarity(title || ' ' || content, $1), CASE WHEN (title || ' ' || content) ILIKE '%' || $1 || '%' THEN 0.5 ELSE 0 END) AS score
       FROM myfy_ai_chunks
       WHERE ${channelFilter}
       ORDER BY score DESC
       LIMIT 20`,
      lexParams
    )
    const lexicalRanked = lexRows
      .map((r: any) => ({
        item: {
          id: r.id,
          source_type: r.source_type,
          source_id: r.source_id,
          handle: r.handle,
          title: r.title,
          sales_channel_ids: r.sales_channel_ids,
          url_path: r.url_path,
          content: r.content,
          metadata: r.metadata ?? {},
        },
        score: Math.max(Number(r.score ?? 0), lexicalOverlapScore(query, `${r.title} ${r.content}`)),
      }))
      .filter((r: { score: number }) => r.score > 0.01)

    return fuseHybridResults(vectorRanked, lexicalRanked, topK).map((r) => ({
      chunk: r.item,
      vector_score: r.vector_score,
      lexical_score: r.lexical_score,
      rrf_score: r.rrf_score,
    }))
  }
}

export const DEFAULT_STORE_POLICIES = [
  {
    id: "shipping-policy",
    title: "Shipping Policy / 物流配送政策",
    url_path: "/shipping",
    content:
      "Orders are processed within 1-2 business days. Standard shipping covers the US ($5 flat rate in USD) and EU (€5 flat rate in EUR). Delivery typically takes 5-10 business days with tracking provided via email.",
  },
  {
    id: "returns-policy",
    title: "Returns & Warranty Policy / 退换货与质保",
    url_path: "/returns",
    content:
      "30-day return policy for unused items in original packaging. Lighting fixtures include a 1-year limited warranty for manufacturing defects. Refunds are returned to the original payment method within 5-7 business days after inspection.",
  },
  {
    id: "payment-policy",
    title: "Payment & Security / 支付方式",
    url_path: "/terms",
    content:
      "This demo store supports Alipay Sandbox (支付宝沙箱) and Manual Test Checkout. Payments are verified with cryptographic signatures and idempotent webhooks. AI assistants cannot charge payments automatically; buyers always confirm payment directly on the checkout page.",
  },
]
