import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Button, Container, Heading, Input, Table, Text } from "@medusajs/ui"
import { useEffect, useState } from "react"

interface Issue {
  code: string
  severity: "high" | "medium" | "low"
  message: string
}

interface CatalogRow {
  id: string
  handle: string
  title: string
  status: string
  thumbnail: string | null
  variant_count: number
  seo_title: string
  seo_description: string
  issues: Issue[]
}

interface Proposal {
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
  detected_issues: Issue[]
  vision_used: boolean
  provider: string
  model: string
  trace_id: string
}

export default function AiCatalogEnrichmentPage() {
  const [products, setProducts] = useState<CatalogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [generatingId, setGeneratingId] = useState<string | null>(null)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [editSeoTitle, setEditSeoTitle] = useState("")
  const [editSeoDesc, setEditSeoDesc] = useState("")
  const [publishOnApprove, setPublishOnApprove] = useState(false)
  const [applying, setApplying] = useState(false)
  const [statusMsg, setStatusMsg] = useState("")
  const [error, setError] = useState("")

  async function loadProducts() {
    setLoading(true)
    setError("")
    try {
      const r = await fetch("/admin/myfy/ai/catalog-enrichment", { credentials: "include" })
      const d = await r.json()
      if (!r.ok) throw new Error(d.message || "Failed to load products")
      setProducts(d.products ?? [])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadProducts()
  }, [])

  async function generateProposal(productId: string) {
    setGeneratingId(productId)
    setError("")
    setStatusMsg("")
    try {
      const r = await fetch("/admin/myfy/ai/catalog-enrichment", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: productId }),
      })
      const d = (await r.json()) as Proposal & { message?: string }
      if (!r.ok) throw new Error(d.message || "Failed to generate proposal")
      setProposal(d)
      setEditSeoTitle(d.after.seo_title)
      setEditSeoDesc(d.after.seo_description)
      setPublishOnApprove(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setGeneratingId(null)
    }
  }

  async function approveProposal() {
    if (!proposal) return
    setApplying(true)
    setError("")
    setStatusMsg("")
    try {
      const r = await fetch("/admin/myfy/ai/catalog-enrichment/apply", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: proposal.product_id,
          seo_title: editSeoTitle,
          seo_description: editSeoDesc,
          highlights: proposal.after.highlights,
          specs: proposal.after.specs,
          image_alts: proposal.after.image_alts,
          publish: publishOnApprove,
        }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.message || "Failed to apply enrichment")
      setStatusMsg(`已人工批准并写入商品 ${proposal.handle}（当前状态：${d.status}，trace: ${d.trace_id}）`)
      setProposal(null)
      await loadProducts()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setApplying(false)
    }
  }

  return (
    <Container className="flex flex-col gap-6" data-testid="ai-catalog-page">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Heading level="h1">AI 商品上架与 SEO 审核工作台 (Human-in-the-Loop)</Heading>
          <Text>
            针对 CSV 导入的草稿/在售商品，自动诊断 SKU/库存/SEO 缺项，结合多模态视觉（Gemini/OpenAI）与正文提炼生成 Before/After 提案；必须经人工批准才会写入数据库或发布。
          </Text>
        </div>
        <Button type="button" variant="secondary" disabled={loading} onClick={() => void loadProducts()}>
          {loading ? "加载中…" : "刷新商品列表"}
        </Button>
      </div>

      {error && <Text role="alert">{error}</Text>}
      {statusMsg && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
          {statusMsg}
        </div>
      )}

      {proposal && (
        <section className="flex flex-col gap-4 rounded-xl border-2 border-indigo-200 bg-ui-bg-subtle p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div>
              <Heading level="h2">Before / After 人工审核提案：{proposal.title}</Heading>
              <Text className="text-xs">
                model: {proposal.provider}/{proposal.model} · 多模态视觉：
                {proposal.vision_used ? "已启用" : "文本/规则模式"} · trace: {proposal.trace_id}
              </Text>
            </div>
            <Button type="button" variant="secondary" onClick={() => setProposal(null)}>
              放弃提案
            </Button>
          </div>

          <Text className="text-sm">{proposal.after.summary_zh}</Text>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2 rounded-lg border bg-white p-4">
              <Heading level="h3">Before（当前线上/草稿元数据）</Heading>
              <Text className="text-xs font-semibold">SEO Title</Text>
              <div className="rounded bg-zinc-100 p-2 text-xs">{proposal.before.seo_title || "（空）"}</div>
              <Text className="text-xs font-semibold">SEO Description</Text>
              <div className="rounded bg-zinc-100 p-2 text-xs">{proposal.before.seo_description || "（空）"}</div>
              <Text className="text-xs font-semibold">自动诊断风险项 ({proposal.detected_issues.length})</Text>
              <ul className="space-y-1 text-xs">
                {proposal.detected_issues.map((iss) => (
                  <li key={iss.code} className="rounded bg-amber-50 px-2 py-1 text-amber-900">
                    [{iss.severity.toUpperCase()}] {iss.message}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-3 rounded-lg border bg-white p-4">
              <Heading level="h3">After（AI 建议 · 人工可微调）</Heading>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                SEO Title ({editSeoTitle.length} / 70)
                <Input value={editSeoTitle} onChange={(e) => setEditSeoTitle(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                SEO Description ({editSeoDesc.length} / 160)
                <textarea
                  rows={3}
                  className="rounded border p-2 text-xs font-normal"
                  value={editSeoDesc}
                  onChange={(e) => setEditSeoDesc(e.target.value)}
                />
              </label>
              <div>
                <Text className="text-xs font-semibold">提炼卖点 ({proposal.after.highlights.length})</Text>
                <ul className="mt-1 list-disc pl-4 text-xs">
                  {proposal.after.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              </div>
              {proposal.after.specs.length > 0 && (
                <div>
                  <Text className="text-xs font-semibold">结构化规格</Text>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {proposal.after.specs.map((s) => (
                      <span key={s.key} className="rounded bg-zinc-100 px-2 py-0.5 text-xs">
                        {s.key}: {s.value}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={publishOnApprove}
                onChange={(e) => setPublishOnApprove(e.target.checked)}
              />
              人工确认风险项无误，批准同时发布商品（Publish）
            </label>
            <Button type="button" disabled={applying || editSeoDesc.length > 160} onClick={() => void approveProposal()}>
              {applying ? "写入中…" : "人工批准并写入 (HITL Approve)"}
            </Button>
          </div>
        </section>
      )}

      <Table>
        <Table.Header>
          <Table.Row>
            <Table.HeaderCell>Product</Table.HeaderCell>
            <Table.HeaderCell>Status</Table.HeaderCell>
            <Table.HeaderCell>SEO 完整度</Table.HeaderCell>
            <Table.HeaderCell>待审风险项</Table.HeaderCell>
            <Table.HeaderCell>操作</Table.HeaderCell>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {products.map((p) => (
            <Table.Row key={p.id}>
              <Table.Cell>
                <div className="font-medium">{p.title}</div>
                <div className="text-xs text-ui-fg-subtle">{p.handle} · {p.variant_count} variants</div>
              </Table.Cell>
              <Table.Cell className="text-xs">{p.status}</Table.Cell>
              <Table.Cell className="text-xs">
                {p.seo_title && p.seo_description ? "已补全" : "待补全"}
              </Table.Cell>
              <Table.Cell className="text-xs">
                {p.issues.length ? p.issues.map((i) => i.code).join(", ") : "无异常"}
              </Table.Cell>
              <Table.Cell>
                <Button
                  type="button"
                  size="small"
                  variant="secondary"
                  disabled={generatingId === p.id}
                  onClick={() => void generateProposal(p.id)}
                >
                  {generatingId === p.id ? "生成中…" : "生成 AI 提案"}
                </Button>
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
    </Container>
  )
}

export const config = defineRouteConfig({
  label: "AI Catalog SEO",
})
