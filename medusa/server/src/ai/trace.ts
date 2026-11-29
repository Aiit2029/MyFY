import { randomBytes } from "node:crypto"
import { redactPii } from "./guardrails"

export type AiAgentName =
  | "storefront_rag"
  | "analytics_copilot"
  | "catalog_enrichment"
  | "anomaly_digest"

export interface TraceRetrievalHit {
  title: string
  handle: string
  url_path: string
  rrf_score: number
  vector_score: number
  lexical_score: number
  snippet: string
}

export interface TraceToolCall {
  name: string
  args_summary: string
  ok: boolean
  duration_ms: number
}

export interface AiTraceRecord {
  id: string
  agent: AiAgentName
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

const MAX_MEMORY_TRACES = 200
const memoryTraces: AiTraceRecord[] = []
let pgTableReady = false

async function getPgPool(): Promise<{ query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> } | null> {
  if (!process.env.DATABASE_URL || process.env.MYFY_DISABLE_PG_TRACE === "1") return null
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool } = require("pg") as { Pool: new (cfg: { connectionString: string; max?: number }) => any }
    const g = globalThis as { __myfyAiPgPool?: any }
    if (!g.__myfyAiPgPool) {
      g.__myfyAiPgPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
    }
    if (!pgTableReady) {
      await g.__myfyAiPgPool.query(`
        CREATE TABLE IF NOT EXISTS myfy_ai_traces (
          id TEXT PRIMARY KEY,
          agent TEXT NOT NULL,
          sales_channel_id TEXT,
          provider TEXT NOT NULL,
          model TEXT NOT NULL,
          input_preview TEXT NOT NULL,
          output_preview TEXT NOT NULL,
          retrieval_hits JSONB NOT NULL DEFAULT '[]'::jsonb,
          tool_calls JSONB NOT NULL DEFAULT '[]'::jsonb,
          guardrail_events JSONB NOT NULL DEFAULT '[]'::jsonb,
          prompt_tokens INT NOT NULL DEFAULT 0,
          completion_tokens INT NOT NULL DEFAULT 0,
          total_tokens INT NOT NULL DEFAULT 0,
          latency_ms INT NOT NULL DEFAULT 0,
          status TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_myfy_ai_traces_created ON myfy_ai_traces (created_at DESC);
      `)
      pgTableReady = true
    }
    return g.__myfyAiPgPool
  } catch {
    return null
  }
}

export async function recordAiTrace(
  input: Omit<AiTraceRecord, "id" | "created_at" | "input_preview" | "output_preview"> & {
    input: string
    output: string
  }
): Promise<AiTraceRecord> {
  const record: AiTraceRecord = {
    id: `tr_${Date.now()}_${randomBytes(4).toString("hex")}`,
    agent: input.agent,
    sales_channel_id: input.sales_channel_id,
    provider: input.provider,
    model: input.model,
    input_preview: redactPii(input.input),
    output_preview: redactPii(input.output),
    retrieval_hits: input.retrieval_hits.slice(0, 10),
    tool_calls: input.tool_calls.slice(0, 12),
    guardrail_events: input.guardrail_events,
    prompt_tokens: input.prompt_tokens,
    completion_tokens: input.completion_tokens,
    total_tokens: input.total_tokens,
    latency_ms: Math.max(0, Math.round(input.latency_ms)),
    status: input.status,
    created_at: new Date().toISOString(),
  }

  memoryTraces.unshift(record)
  if (memoryTraces.length > MAX_MEMORY_TRACES) memoryTraces.pop()

  const pool = await getPgPool()
  if (pool) {
    await pool
      .query(
        `INSERT INTO myfy_ai_traces
          (id, agent, sales_channel_id, provider, model, input_preview, output_preview,
           retrieval_hits, tool_calls, guardrail_events, prompt_tokens, completion_tokens,
           total_tokens, latency_ms, status, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15,$16)`,
        [
          record.id,
          record.agent,
          record.sales_channel_id,
          record.provider,
          record.model,
          record.input_preview,
          record.output_preview,
          JSON.stringify(record.retrieval_hits),
          JSON.stringify(record.tool_calls),
          JSON.stringify(record.guardrail_events),
          record.prompt_tokens,
          record.completion_tokens,
          record.total_tokens,
          record.latency_ms,
          record.status,
          record.created_at,
        ]
      )
      .catch(() => {})
  }
  return record
}

export async function listAiTraces(opts: {
  limit?: number
  agent?: string
} = {}): Promise<{ traces: AiTraceRecord[]; summary: { total: number; blocked: number; avg_latency_ms: number; total_tokens: number } }> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200)
  let traces: AiTraceRecord[] = []

  const pool = await getPgPool()
  if (pool) {
    try {
      const sql = opts.agent
        ? `SELECT * FROM myfy_ai_traces WHERE agent = $1 ORDER BY created_at DESC LIMIT $2`
        : `SELECT * FROM myfy_ai_traces ORDER BY created_at DESC LIMIT $1`
      const { rows } = await pool.query(sql, opts.agent ? [opts.agent, limit] : [limit])
      traces = rows.map((r) => ({
        ...r,
        created_at: new Date(r.created_at).toISOString(),
      }))
    } catch {
      traces = []
    }
  }

  if (!traces.length) {
    traces = memoryTraces
      .filter((t) => !opts.agent || t.agent === opts.agent)
      .slice(0, limit)
  }

  const total = traces.length
  const blocked = traces.filter((t) => t.status === "blocked").length
  const total_tokens = traces.reduce((s, t) => s + Number(t.total_tokens || 0), 0)
  const avg_latency_ms = total
    ? Math.round(traces.reduce((s, t) => s + Number(t.latency_ms || 0), 0) / total)
    : 0

  return { traces, summary: { total, blocked, avg_latency_ms, total_tokens } }
}

export function clearMemoryTraces() {
  memoryTraces.length = 0
}
