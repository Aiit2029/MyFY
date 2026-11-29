import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Button, Container, Heading, Table, Text } from "@medusajs/ui"
import { useEffect, useState } from "react"

interface TraceRetrievalHit {
  title: string
  handle: string
  url_path: string
  rrf_score: number
  vector_score: number
  lexical_score: number
  snippet: string
}

interface TraceToolCall {
  name: string
  args_summary: string
  ok: boolean
  duration_ms: number
}

interface AiTraceRecord {
  id: string
  agent: string
  sales_channel_id: string | null
  provider: string
  model: string
  input_preview: string
  output_preview: string
  retrieval_hits: TraceRetrievalHit[]
  tool_calls: TraceToolCall[]
  guardrail_events: string[]
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  latency_ms: number
  status: "ok" | "blocked" | "error"
  created_at: string
}

interface TraceResponse {
  traces: AiTraceRecord[]
  summary: { total: number; blocked: number; avg_latency_ms: number; total_tokens: number }
}

const AGENTS = [
  { value: "", label: "All Agents" },
  { value: "storefront_rag", label: "Storefront RAG + MCP" },
  { value: "analytics_copilot", label: "Analytics Copilot" },
  { value: "catalog_enrichment", label: "Catalog SEO HITL" },
  { value: "anomaly_digest", label: "Anomaly Digest" },
]

export default function AiTracesPage() {
  const [agent, setAgent] = useState("")
  const [data, setData] = useState<TraceResponse | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  async function load(filterAgent = agent) {
    setLoading(true)
    setError("")
    try {
      const qs = new URLSearchParams({ limit: "80", ...(filterAgent ? { agent: filterAgent } : {}) })
      const r = await fetch(`/admin/myfy/ai/traces?${qs}`, { credentials: "include" })
      const d = (await r.json()) as TraceResponse & { message?: string }
      if (!r.ok) throw new Error(d.message || "Failed to load AI traces")
      setData(d)
      if (!selectedId && d.traces.length) setSelectedId(d.traces[0].id)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load("")
  }, [])

  const selected = data?.traces.find((t) => t.id === selectedId) ?? null

  return (
    <Container className="flex flex-col gap-6" data-testid="ai-traces-page">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Heading level="h1">AI 可观测性日志 / AI Agent Traces</Heading>
          <Text>
            实时追踪 RAG 混合检索命中分（Vector + Lexical + RRF）、Tool Calling 耗时、Prompt Injection 护栏拦截与 Token 成本。
          </Text>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Filter by agent"
            className="rounded border px-3 py-2 text-sm"
            value={agent}
            onChange={(e) => {
              setAgent(e.target.value)
              void load(e.target.value)
            }}
          >
            {AGENTS.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
          <Button type="button" variant="secondary" disabled={loading} onClick={() => void load()}>
            {loading ? "刷新中…" : "刷新日志"}
          </Button>
        </div>
      </div>

      {error && <Text role="alert">{error}</Text>}

      {data && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <div className="rounded-lg border p-4">
            <Text className="text-xs text-ui-fg-subtle">调用总数 (Traces)</Text>
            <Heading level="h2">{data.summary.total}</Heading>
          </div>
          <div className="rounded-lg border p-4">
            <Text className="text-xs text-ui-fg-subtle">安全护栏拦截 (Blocked)</Text>
            <Heading level="h2">{data.summary.blocked}</Heading>
          </div>
          <div className="rounded-lg border p-4">
            <Text className="text-xs text-ui-fg-subtle">平均耗时 (Avg Latency)</Text>
            <Heading level="h2">{data.summary.avg_latency_ms} ms</Heading>
          </div>
          <div className="rounded-lg border p-4">
            <Text className="text-xs text-ui-fg-subtle">累计 Token 消耗</Text>
            <Heading level="h2">{data.summary.total_tokens}</Heading>
          </div>
        </div>
      )}

      {data && data.traces.length === 0 && (
        <Text>暂无 AI 调用记录。可在前台体验 AI 导购、在 Analytics 页运行 Copilot，或执行 Catalog SEO 提案后刷新查看。</Text>
      )}

      {data && data.traces.length > 0 && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 overflow-x-auto">
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Time</Table.HeaderCell>
                  <Table.HeaderCell>Agent</Table.HeaderCell>
                  <Table.HeaderCell>Status</Table.HeaderCell>
                  <Table.HeaderCell>Model</Table.HeaderCell>
                  <Table.HeaderCell>Latency</Table.HeaderCell>
                  <Table.HeaderCell>Input</Table.HeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {data.traces.map((t) => (
                  <Table.Row
                    key={t.id}
                    onClick={() => setSelectedId(t.id)}
                    className={`cursor-pointer ${selectedId === t.id ? "bg-ui-bg-subtle" : ""}`}
                  >
                    <Table.Cell className="whitespace-nowrap text-xs">
                      {t.created_at.replace("T", " ").slice(5, 19)}
                    </Table.Cell>
                    <Table.Cell className="text-xs font-mono">{t.agent}</Table.Cell>
                    <Table.Cell className="text-xs">
                      <span
                        className={`rounded px-2 py-0.5 font-medium ${
                          t.status === "blocked"
                            ? "bg-amber-100 text-amber-900"
                            : t.status === "error"
                              ? "bg-red-100 text-red-900"
                              : "bg-emerald-100 text-emerald-900"
                        }`}
                      >
                        {t.status}
                      </span>
                    </Table.Cell>
                    <Table.Cell className="text-xs">{t.model}</Table.Cell>
                    <Table.Cell className="text-xs">{t.latency_ms}ms</Table.Cell>
                    <Table.Cell className="max-w-[200px] truncate text-xs">{t.input_preview}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          </div>

          <div className="lg:col-span-5 flex flex-col gap-4 rounded-lg border p-4">
            {!selected ? (
              <Text>点击左侧任意一条 Trace 查看检索命中与工具调用详情。</Text>
            ) : (
              <>
                <div className="flex items-center justify-between border-b pb-2">
                  <Heading level="h3">{selected.id}</Heading>
                  <Text className="text-xs">
                    {selected.provider} / {selected.model} · {selected.total_tokens} tokens
                  </Text>
                </div>

                <div>
                  <Text className="text-xs font-semibold">用户输入 (PII 已脱敏)</Text>
                  <pre className="mt-1 whitespace-pre-wrap rounded bg-ui-bg-subtle p-2 text-xs">
                    {selected.input_preview}
                  </pre>
                </div>

                <div>
                  <Text className="text-xs font-semibold">Agent 输出摘要</Text>
                  <pre className="mt-1 whitespace-pre-wrap rounded bg-ui-bg-subtle p-2 text-xs">
                    {selected.output_preview}
                  </pre>
                </div>

                {selected.guardrail_events.length > 0 && (
                  <div className="rounded border border-amber-300 bg-amber-50 p-2">
                    <Text className="text-xs font-semibold text-amber-900">
                      Guardrail Events: {selected.guardrail_events.join(", ")}
                    </Text>
                  </div>
                )}

                <div>
                  <Text className="text-xs font-semibold">
                    Tool Calling 轨迹 ({selected.tool_calls.length})
                  </Text>
                  {selected.tool_calls.length === 0 ? (
                    <Text className="text-xs text-ui-fg-subtle">无工具调用</Text>
                  ) : (
                    <ul className="mt-1 space-y-1 text-xs">
                      {selected.tool_calls.map((tc, i) => (
                        <li key={i} className="rounded border p-2 font-mono">
                          [{tc.ok ? "OK" : "FAIL"}] {tc.name} ({tc.duration_ms}ms) — {tc.args_summary}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <Text className="text-xs font-semibold">
                    Hybrid RAG 检索命中 ({selected.retrieval_hits.length})
                  </Text>
                  {selected.retrieval_hits.length === 0 ? (
                    <Text className="text-xs text-ui-fg-subtle">无知识库检索</Text>
                  ) : (
                    <ul className="mt-1 space-y-2 text-xs">
                      {selected.retrieval_hits.map((h, i) => (
                        <li key={i} className="rounded border p-2">
                          <div className="font-semibold">
                            {h.title} ({h.url_path})
                          </div>
                          <div className="text-[11px] text-ui-fg-subtle">
                            RRF: {h.rrf_score} · Vector: {h.vector_score} · Lexical: {h.lexical_score}
                          </div>
                          <div className="mt-1 text-ui-fg-base">{h.snippet}</div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </Container>
  )
}

export const config = defineRouteConfig({
  label: "AI Traces",
})
