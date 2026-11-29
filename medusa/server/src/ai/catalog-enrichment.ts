import { AiConfig, chatCompletion, ChatMessage, resolveAiConfig } from "./llm"
import { stripHtmlStructured } from "./rag"
import { recordAiTrace } from "./trace"

export interface EnrichableProduct {
  id: string
  handle: string
  title: string
  status?: string
  description?: string | null
  thumbnail?: string | null
  images?: { url: string; metadata?: Record<string, unknown> | null }[]
  metadata?: Record<string, any> | null
  variants?: {
    id: string
    title?: string | null
    sku?: string | null
    manage_inventory?: boolean | null
    prices?: { amount: number; currency_code: string }[]
  }[]
}

export interface ProductQualityIssue {
  code: string
  severity: "high" | "medium" | "low"
  message: string
}

export interface CatalogEnrichmentProposal {
  product_id: string
  handle: string
  title: string
  status: string
  before: {
    seo_title: string
    seo_description: string
    image_alt_count: number
    review_flags: string[]
  }
  after: {
    seo_title: string
    seo_description: string
    highlights: string[]
    specs: { key: string; value: string }[]
    image_alts: Record<string, string>
    summary_zh: string
  }
  detected_issues: ProductQualityIssue[]
  vision_used: boolean
  provider: string
  model: string
  trace_id: string
}

function clampText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`
}

function isPublicHttpsUrl(url?: string | null): url is string {
  if (!url) return false
  try {
    const u = new URL(url)
    if (u.protocol !== "https:") return false
    const host = u.hostname.toLowerCase()
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.endsWith(".local")
    ) {
      return false
    }
    return true
  } catch {
    return false
  }
}

export function auditProductQuality(product: EnrichableProduct): ProductQualityIssue[] {
  const issues: ProductQualityIssue[] = []
  const meta = product.metadata ?? {}
  const importFlags: string[] = Array.isArray(meta.myfy_import?.review_flags)
    ? meta.myfy_import.review_flags
    : []

  const seoTitle = typeof meta.seo_title === "string" ? meta.seo_title.trim() : ""
  const seoDesc = typeof meta.seo_description === "string" ? meta.seo_description.trim() : ""

  if (!seoTitle) {
    issues.push({ code: "missing_seo_title", severity: "medium", message: "缺少 SEO Title，影响搜索引擎收录标题" })
  }
  if (!seoDesc) {
    issues.push({
      code: "missing_seo_description",
      severity: "medium",
      message: "缺少 SEO Description，列表与搜索摘要为空",
    })
  } else if (seoDesc.length > 160) {
    issues.push({
      code: "seo_description_too_long",
      severity: "low",
      message: `当前 SEO Description 超过 160 字符 (${seoDesc.length})`,
    })
  }

  const variants = product.variants ?? []
  const missingSkuCount = variants.filter((v) => !v.sku || !String(v.sku).trim()).length
  if (missingSkuCount > 0) {
    issues.push({
      code: "missing_sku",
      severity: "high",
      message: `${missingSkuCount}/${variants.length} 个变体缺少 SKU 编码`,
    })
  }

  const badPrice = variants.some((v) =>
    (v.prices ?? []).some((p) => !Number.isFinite(Number(p.amount)) || Number(p.amount) <= 0 || Number(p.amount) > 50000)
  )
  const noPrice = variants.length > 0 && variants.every((v) => !(v.prices ?? []).length)
  if (badPrice || noPrice) {
    issues.push({
      code: "price_review_required",
      severity: "high",
      message: noPrice ? "变体未设置售价" : "检测到异常价格（<=0 或超高价），需人工复核",
    })
  }

  if (importFlags.includes("inventory_unverified")) {
    issues.push({
      code: "inventory_unverified",
      severity: "high",
      message: "导入时未核验真实库存数量（inventory_unverified）",
    })
  }

  if (importFlags.includes("image_download_failed") || importFlags.includes("external_images")) {
    issues.push({
      code: "image_hosting_review",
      severity: "medium",
      message: "存在外链图片或部分图片本地化失败，建议核对图床",
    })
  }

  const rawHtml = product.description ?? ""
  if (rawHtml.length > 15_000) {
    issues.push({
      code: "heavy_html_description",
      severity: "low",
      message: `原始商品描述 HTML 体积较大 (${Math.round(rawHtml.length / 1024)} KB)，适合提炼结构化卖点`,
    })
  }

  const imageAltMap = (meta.myfy_import?.image_alt ?? {}) as Record<string, string>
  const imageCount = (product.images ?? []).length
  const missingAlts = (product.images ?? []).filter(
    (img) => !img.metadata?.alt && !imageAltMap[img.url]
  ).length
  if (imageCount > 0 && missingAlts > 0) {
    issues.push({
      code: "missing_image_alt",
      severity: "low",
      message: `${missingAlts}/${imageCount} 张商品图缺少无障碍与 SEO alt 描述`,
    })
  }

  return issues
}

function extractSpecsAndHighlights(title: string, plainDescription: string): {
  highlights: string[]
  specs: { key: string; value: string }[]
} {
  const specs: { key: string; value: string }[] = []
  const seenKeys = new Set<string>()
  const lines = plainDescription
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 4)

  const specPatterns: { key: string; regex: RegExp }[] = [
    { key: "Material", regex: /(?:material|finish|材质|工艺)\s*[:：]\s*([^\n.;]{2,60})/i },
    { key: "Dimensions", regex: /(?:size|dimensions?|diameter|height|尺寸|规格)\s*[:：]\s*([^\n.;]{2,60})/i },
    { key: "Light Source", regex: /(?:bulb|light\s*source|wattage|led|e26|e27|光源|功率)\s*[:：]?\s*([^\n.;]{2,60})/i },
    { key: "Voltage", regex: /(?:voltage|电压)\s*[:：]?\s*([0-9]{2,3}\s*[-~]?\s*[0-9]{0,3}\s*v[^\n.;]{0,30})/i },
    { key: "Space", regex: /(?:room|application|space|适用空间)\s*[:：]\s*([^\n.;]{2,60})/i },
  ]

  for (const { key, regex } of specPatterns) {
    const m = plainDescription.match(regex)
    if (m && m[1] && !seenKeys.has(key)) {
      seenKeys.add(key)
      specs.push({ key, value: clampText(m[1], 60) })
    }
  }

  const highlights: string[] = []
  for (const line of lines) {
    if (highlights.length >= 4) break
    if (line.length >= 18 && line.length <= 140 && !/^https?:/i.test(line)) {
      highlights.push(clampText(line, 120))
    }
  }
  if (!highlights.length) {
    highlights.push(
      `Curated ${title} designed for modern residential and studio interiors.`,
      "Crafted with clean proportions and warm ambient illumination.",
      "Backed by 30-day returns and 1-year limited lighting warranty."
    )
  }

  return { highlights: highlights.slice(0, 5), specs: specs.slice(0, 6) }
}

function buildDeterministicEnrichment(product: EnrichableProduct) {
  const plain = stripHtmlStructured(product.description ?? "")
  const { highlights, specs } = extractSpecsAndHighlights(product.title, plain)
  const specSnippet = specs
    .slice(0, 2)
    .map((s) => `${s.key}: ${s.value}`)
    .join(" · ")
  const seoTitle = clampText(`${product.title} | Modern Lighting`, 65)
  const rawDesc = specSnippet
    ? `Shop ${product.title}. ${specSnippet}. ${highlights[0] ?? ""}`
    : `Shop ${product.title}. ${plain || highlights[0] || "Modern lighting fixture with worldwide delivery."}`
  const seoDescription = clampText(rawDesc, 160)

  const imageAlts: Record<string, string> = {}
  const urls = (product.images ?? []).map((i) => i.url).filter(Boolean)
  if (!urls.length && product.thumbnail) urls.push(product.thumbnail)
  urls.slice(0, 5).forEach((url, idx) => {
    const angle = idx === 0 ? "main view" : idx === 1 ? "detail closeup" : `interior view ${idx + 1}`
    imageAlts[url] = clampText(`${product.title} — ${angle}`, 110)
  })

  return {
    seo_title: seoTitle,
    seo_description: seoDescription,
    highlights,
    specs,
    image_alts: imageAlts,
    summary_zh: `已基于商品标题与清洗后的正文提炼 ${highlights.length} 条卖点、${specs.length} 项规格参数，并生成符合 SEO 规范（≤160 字符）的标题、描述及 ${Object.keys(imageAlts).length} 张图片 alt 文本。请人工复核后点击批准写入。`,
  }
}

export async function generateCatalogEnrichmentProposal(
  product: EnrichableProduct,
  deps: { config?: AiConfig; fetchImpl?: typeof fetch } = {}
): Promise<CatalogEnrichmentProposal> {
  const started = Date.now()
  const config = deps.config ?? resolveAiConfig()
  const detectedIssues = auditProductQuality(product)
  const meta = product.metadata ?? {}
  const existingImageAlts = (meta.myfy_import?.image_alt ?? {}) as Record<string, string>
  const baseline = buildDeterministicEnrichment(product)

  let finalAfter = baseline
  let visionUsed = false
  let usedProvider: string = config.provider
  let usedModel: string = config.model
  let promptTokens = 0
  let completionTokens = 0
  let totalTokens = 0

  const plainBody = stripHtmlStructured(product.description ?? "").slice(0, 3500)
  const candidateImage =
    [product.thumbnail, ...(product.images ?? []).map((i) => i.url)].find((u) => isPublicHttpsUrl(u)) ?? null
  const canUseVision = config.visionProvider !== "mock" && !!candidateImage
  const canUseTextLlm = config.provider !== "mock"

  if (canUseVision || canUseTextLlm) {
    const promptText = [
      "You are an e-commerce catalog SEO & merchandising editor. Return STRICT JSON ONLY matching this schema:",
      "{",
      '  "seo_title": "string (<= 65 chars, concise English product SEO title)",',
      '  "seo_description": "string (<= 160 chars, persuasive meta description grounded strictly in provided facts)",',
      '  "highlights": ["3 to 5 short factual bullet points"],',
      '  "specs": [{"key": "Material|Dimensions|Light Source|Voltage|Style", "value": "factual value"}],',
      '  "main_image_alt": "string (<= 110 chars, descriptive alt text for the product hero image)",',
      '  "summary_zh": "1-2 concise Chinese sentences summarizing what was enriched for the human reviewer"',
      "}",
      "Never fabricate dimensions, certifications, or prices not supported by the product data or image.",
      `Product Title: ${product.title}`,
      `Handle: ${product.handle}`,
      `Variants: ${(product.variants ?? []).map((v) => `${v.title || "Default"} (SKU:${v.sku || "none"})`).join(", ").slice(0, 400)}`,
      `Cleaned Description:\n${plainBody || "(empty)"}`,
    ].join("\n")

    const messages: ChatMessage[] = [
      { role: "system", content: "Return strictly valid JSON with no markdown fences." },
      canUseVision && candidateImage
        ? {
            role: "user",
            content: [
              { type: "text", text: promptText },
              { type: "image_url", image_url: { url: candidateImage } },
            ],
          }
        : { role: "user", content: promptText },
    ]

    try {
      const res = await chatCompletion(
        { messages, temperature: 0.2, maxTokens: 900, jsonMode: !canUseVision, useVision: canUseVision },
        config,
        deps.fetchImpl
      )
      visionUsed = canUseVision && res.provider !== "mock"
      usedProvider = res.provider
      usedModel = res.model
      promptTokens = res.usage.promptTokens
      completionTokens = res.usage.completionTokens
      totalTokens = res.usage.totalTokens

      const raw = res.content.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim()
      if (raw) {
        const parsed = JSON.parse(raw) as {
          seo_title?: string
          seo_description?: string
          highlights?: string[]
          specs?: { key: string; value: string }[]
          main_image_alt?: string
          summary_zh?: string
        }
        const mergedAlts = { ...baseline.image_alts }
        const firstUrl = Object.keys(mergedAlts)[0]
        if (firstUrl && typeof parsed.main_image_alt === "string" && parsed.main_image_alt.trim()) {
          mergedAlts[firstUrl] = clampText(parsed.main_image_alt, 110)
        }
        finalAfter = {
          seo_title:
            typeof parsed.seo_title === "string" && parsed.seo_title.trim()
              ? clampText(parsed.seo_title, 70)
              : baseline.seo_title,
          seo_description:
            typeof parsed.seo_description === "string" && parsed.seo_description.trim()
              ? clampText(parsed.seo_description, 160)
              : baseline.seo_description,
          highlights:
            Array.isArray(parsed.highlights) && parsed.highlights.length
              ? parsed.highlights.map((h) => clampText(String(h), 140)).filter(Boolean).slice(0, 5)
              : baseline.highlights,
          specs:
            Array.isArray(parsed.specs) && parsed.specs.length
              ? parsed.specs
                  .filter((s) => s && s.key && s.value)
                  .map((s) => ({ key: clampText(String(s.key), 32), value: clampText(String(s.value), 80) }))
                  .slice(0, 6)
              : baseline.specs,
          image_alts: mergedAlts,
          summary_zh:
            typeof parsed.summary_zh === "string" && parsed.summary_zh.trim()
              ? clampText(parsed.summary_zh, 260)
              : baseline.summary_zh,
        }
      }
    } catch {
      // Fall back cleanly to deterministic baseline proposal
    }
  }

  const before = {
    seo_title: typeof meta.seo_title === "string" ? meta.seo_title : "",
    seo_description: typeof meta.seo_description === "string" ? meta.seo_description : "",
    image_alt_count: Object.keys(existingImageAlts).length,
    review_flags: Array.isArray(meta.myfy_import?.review_flags) ? meta.myfy_import.review_flags : [],
  }

  const trace = await recordAiTrace({
    agent: "catalog_enrichment",
    sales_channel_id: null,
    provider: usedProvider,
    model: usedModel,
    input: `enrich product ${product.handle} (${product.id})`,
    output: `seo_title="${finalAfter.seo_title}" | seo_desc_len=${finalAfter.seo_description.length} | issues=${detectedIssues.length} | vision=${visionUsed}`,
    retrieval_hits: [],
    tool_calls: [
      {
        name: visionUsed ? "multimodal_seo_enrichment" : "catalog_seo_enrichment",
        args_summary: `product:${product.handle},issues:${detectedIssues.length},hitl:pending_approval`,
        ok: true,
        duration_ms: Date.now() - started,
      },
    ],
    guardrail_events: [],
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: totalTokens,
    latency_ms: Date.now() - started,
    status: "ok",
  })

  return {
    product_id: product.id,
    handle: product.handle,
    title: product.title,
    status: product.status ?? "draft",
    before,
    after: finalAfter,
    detected_issues: detectedIssues,
    vision_used: visionUsed,
    provider: usedProvider,
    model: usedModel,
    trace_id: trace.id,
  }
}
