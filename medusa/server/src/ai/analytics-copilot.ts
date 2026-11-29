import { aggregate, filters, Order } from "../analytics"
import { detectPromptInjection } from "./guardrails"
import { AiConfig, chatCompletion, ChatMessage, resolveAiConfig, ToolDefinition } from "./llm"
import { recordAiTrace, TraceToolCall } from "./trace"

export type AnalyticsReport = ReturnType<typeof aggregate>

export interface SalesAnomaly {
  severity: "high" | "medium" | "info"
  code: string
  currency_code: string
  title: string
  detail: string
}

export interface AnalyticsCopilotDeps {
  listSalesChannels: () => Promise<{ id: string; name: string }[]>
  runAnalytics: (params: Record<string, string>) => Promise<AnalyticsReport>
  config?: AiConfig
  fetchImpl?: typeof fetch
}

export interface AnalyticsCopilotOutput {
  answer: string
  markdown_report: string
  anomalies: SalesAnomaly[]
  snapshots: { label: string; report: AnalyticsReport }[]
  trace_id: string
  provider: string
  model: string
  guardrail_blocked: boolean
}

export function detectSalesAnomalies(report: AnalyticsReport): SalesAnomaly[] {
  const anomalies: SalesAnomaly[] = []
  for (const g of report.currencies) {
    const cur = g.currency_code.toUpperCase()
    if (g.authorized_uncaptured.order_count > 0) {
      anomalies.push({
        severity: "high",
        code: "uncaptured_authorized_orders",
        currency_code: cur,
        title: `${cur} 存在 ${g.authorized_uncaptured.order_count} 笔已授权未捕获订单`,
        detail: `未捕获订单金额合计 ${g.authorized_uncaptured.net_total.toFixed(2)} ${cur}，建议尽快在后台核对付款状态并执行 Capture。`,
      })
    }

    const notPaid = g.payment_status.not_paid?.order_count ?? 0
    if (notPaid > 0 && g.summary.order_count > 0 && notPaid / g.summary.order_count >= 0.4) {
      anomalies.push({
        severity: "medium",
        code: "high_unpaid_ratio",
        currency_code: cur,
        title: `${cur} 未付款订单占比较高 (${Math.round((notPaid / g.summary.order_count) * 100)}%)`,
        detail: `区间内共 ${g.summary.order_count} 笔订单，其中 ${notPaid} 笔处于 not_paid，建议检查支付网关体验或引导转化。`,
      })
    }

    if (g.summary.gross_item_revenue > 0) {
      const discRatio = g.summary.discount_total / g.summary.gross_item_revenue
      if (discRatio > 0.25) {
        anomalies.push({
          severity: "medium",
          code: "high_discount_rate",
          currency_code: cur,
          title: `${cur} 整体折扣率偏高 (${(discRatio * 100).toFixed(1)}%)`,
          detail: `折扣总额 ${g.summary.discount_total.toFixed(2)} ${cur} / 商品毛额 ${g.summary.gross_item_revenue.toFixed(2)} ${cur}，需留意促销叠加与毛利安全。`,
        })
      }
    }

    const activeDays = g.daily.filter((d) => d.order_count > 0)
    if (activeDays.length >= 2) {
      const latest = activeDays[activeDays.length - 1]
      const prior = activeDays.slice(0, -1)
      const avg = prior.reduce((s, d) => s + d.net_total, 0) / prior.length
      if (avg > 0 && latest.net_total < avg * 0.4) {
        anomalies.push({
          severity: "medium",
          code: "daily_revenue_drop",
          currency_code: cur,
          title: `${cur} 最近活跃日 (${latest.date}) 销售额明显低于均值`,
          detail: `当日净额 ${latest.net_total.toFixed(2)} ${cur}，较前期活跃日均值 ${avg.toFixed(2)} ${cur} 下降超过 60%。`,
        })
      }
    }
  }
  return anomalies
}

export function buildMarkdownReport(
  title: string,
  snapshots: { label: string; report: AnalyticsReport }[],
  anomalies: SalesAnomaly[]
): string {
  const lines: string[] = [`# ${title}`, ""]
  for (const snap of snapshots) {
    const { filters: f, currencies } = snap.report
    lines.push(`## ${snap.label} (${f.from} ~ ${f.to}, ${f.tz})`)
    if (!currencies.length) {
      lines.push("- 该窗口内暂无有效订单。", "")
      continue
    }
    for (const g of currencies) {
      const cur = g.currency_code.toUpperCase()
      lines.push(
        `### ${cur}`,
        `- **订单数**: ${g.summary.order_count} | **销量件数**: ${g.summary.units_sold} | **净额**: ${g.summary.net_total.toFixed(2)} ${cur} | **客单价 (AOV)**: ${g.summary.average_order_value.toFixed(2)} ${cur}`,
        `- **毛额**: ${g.summary.gross_item_revenue.toFixed(2)} ${cur} | **折扣**: ${g.summary.discount_total.toFixed(2)} ${cur} | **运费**: ${g.summary.shipping_total.toFixed(2)} ${cur}`,
        `- **已捕获**: ${g.captured.order_count} 笔 (${g.captured.net_total.toFixed(2)} ${cur}) | **授权未捕获**: ${g.authorized_uncaptured.order_count} 笔 (${g.authorized_uncaptured.net_total.toFixed(2)} ${cur})`
      )
      const top = g.top_variants.by_revenue.slice(0, 3)
      if (top.length) {
        lines.push("- **畅销 Top 变体 (按收入)**:")
        for (const t of top) {
          lines.push(
            `  - ${t.product_title} ${t.variant_title ? `(${t.variant_title})` : ""} ${t.sku ? `[${t.sku}]` : ""}: ${t.units} 件 / ${t.revenue.toFixed(2)} ${cur}`
          )
        }
      }
      lines.push("")
    }
  }
  lines.push("## 风险与异常诊断")
  if (!anomalies.length) {
    lines.push("- 未发现高风险异常指标。")
  } else {
    for (const a of anomalies) {
      lines.push(`- **[${a.severity.toUpperCase()}] ${a.title}**：${a.detail}`)
    }
  }
  lines.push("", `> 口径说明：数据由 20 位 BigInt 定点精度聚合引擎计算，不同币种严格隔离不跨币相加，退款不从历史下单额扣减。`)
  return lines.join("\n")
}

const ANALYTICS_TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "query_sales_analytics",
      description:
        "Query exact multi-currency sales metrics (orders, units, gross/net revenue, discount, AOV, daily trend, top products/variants, payment status breakdown) via the controlled MyFY BigInt aggregation API. Never writes raw SQL.",
      parameters: {
        type: "object",
        properties: {
          from: { type: "string", description: "Start local date YYYY-MM-DD" },
          to: { type: "string", description: "End local date YYYY-MM-DD" },
          tz: { type: "string", description: "IANA timezone, default Asia/Shanghai" },
          sales_channel_id: { type: "string", description: "Optional sales channel ID to scope to one shop" },
          currency_code: { type: "string", description: "Optional 3-letter lowercase currency code" },
          top: { type: "integer", description: "Top N items (1-20)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_sales_channels",
      description: "List all configured shops (Sales Channels) with their IDs and names.",
      parameters: { type: "object", properties: {} },
    },
  },
]

export async function runAnalyticsCopilot(
  input: {
    question: string
    from?: string
    to?: string
    tz?: string
    sales_channel_id?: string
    currency_code?: string
  },
  deps: AnalyticsCopilotDeps
): Promise<AnalyticsCopilotOutput> {
  const started = Date.now()
  const config = deps.config ?? resolveAiConfig()
  const question = (input.question || "").trim().slice(0, 1000)

  const check = detectPromptInjection(question)
  if (check.blocked) {
    const refusal =
      "已拦截不安全请求：经营分析 Copilot 仅允许通过受控语义指标 API 查询只读汇总数据，禁止执行任意 SQL 或导出客户隐私信息。"
    const trace = await recordAiTrace({
      agent: "analytics_copilot",
      sales_channel_id: input.sales_channel_id ?? null,
      provider: "guardrail",
      model: "rule-guardrail-v1",
      input: question,
      output: refusal,
      retrieval_hits: [],
      tool_calls: [],
      guardrail_events: check.reasons,
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      latency_ms: Date.now() - started,
      status: "blocked",
    })
    return {
      answer: refusal,
      markdown_report: "",
      anomalies: [],
      snapshots: [],
      trace_id: trace.id,
      provider: "guardrail",
      model: "rule-guardrail-v1",
      guardrail_blocked: true,
    }
  }

  const toolCallsTrace: TraceToolCall[] = []
  const snapshots: { label: string; report: AnalyticsReport }[] = []
  const defaultParams: Record<string, string> = {
    ...(input.from ? { from: input.from } : {}),
    ...(input.to ? { to: input.to } : {}),
    ...(input.tz ? { tz: input.tz } : {}),
    ...(input.sales_channel_id ? { sales_channel_id: input.sales_channel_id } : {}),
    ...(input.currency_code ? { currency_code: input.currency_code } : {}),
  }

  const execTool = async (name: string, args: Record<string, unknown>) => {
    const t0 = Date.now()
    try {
      if (name === "list_sales_channels") {
        const chs = await deps.listSalesChannels()
        toolCallsTrace.push({
          name,
          args_summary: `channels:${chs.length}`,
          ok: true,
          duration_ms: Date.now() - t0,
        })
        return { sales_channels: chs }
      }
      if (name === "query_sales_analytics") {
        const merged: Record<string, string> = { ...defaultParams }
        for (const k of ["from", "to", "tz", "sales_channel_id", "currency_code", "top"]) {
          if (args[k] !== undefined && args[k] !== null && String(args[k]).trim()) {
            merged[k] = String(args[k]).trim()
          }
        }
        const report = await deps.runAnalytics(merged)
        const label = merged.sales_channel_id ? `Shop (${merged.sales_channel_id})` : "All Shops"
        snapshots.push({ label, report })
        toolCallsTrace.push({
          name,
          args_summary: JSON.stringify(merged),
          ok: true,
          duration_ms: Date.now() - t0,
        })
        return report
      }
      toolCallsTrace.push({ name, args_summary: "unknown", ok: false, duration_ms: Date.now() - t0 })
      return { error: "unknown_tool" }
    } catch (err) {
      toolCallsTrace.push({
        name,
        args_summary: `error:${(err as Error).message.slice(0, 80)}`,
        ok: false,
        duration_ms: Date.now() - t0,
      })
      return { error: (err as Error).message }
    }
  }

  let promptTokens = 0
  let completionTokens = 0
  let totalTokens = 0
  let answer = ""

  if (config.provider !== "mock") {
    const messages: ChatMessage[] = [
      {
        role: "system",
        content: [
          "You are the MyFY Sales Analytics Copilot (Text-to-Analytics).",
          "Rules:",
          "1. Always call `query_sales_analytics` (and `list_sales_channels` when comparing shops) to get real numbers before answering.",
          "2. NEVER combine different currencies (e.g. never add USD and EUR). Report each currency separately.",
          "3. Cite exact numbers returned by the tool, highlight uncaptured payment risks or high discount rates, and respond concisely in Chinese with clear bullet points.",
        ].join("\n"),
      },
      {
        role: "user",
        content: `当前页面筛选条件：${JSON.stringify(defaultParams)}\n运营提问：${question}`,
      },
    ]

    for (let round = 0; round < 4; round++) {
      const res = await chatCompletion({ messages, tools: ANALYTICS_TOOLS, temperature: 0.1 }, config, deps.fetchImpl)
      promptTokens += res.usage.promptTokens
      completionTokens += res.usage.completionTokens
      totalTokens += res.usage.totalTokens
      if (res.toolCalls.length) {
        messages.push({ role: "assistant", content: res.content || null, tool_calls: res.toolCalls })
        for (const tc of res.toolCalls) {
          let parsed: Record<string, unknown> = {}
          try {
            parsed = JSON.parse(tc.function.arguments || "{}")
          } catch {}
          const out = await execTool(tc.function.name, parsed)
          messages.push({ role: "tool", tool_call_id: tc.id, name: tc.function.name, content: JSON.stringify(out) })
        }
        continue
      }
      answer = res.content.trim()
      break
    }
  }

  // Ensure at least one baseline snapshot + optional multi-shop comparison in mock mode
  if (!snapshots.length) {
    if (/(对比|比较|compare|各店|两店|shop a|shop b)/i.test(question)) {
      const channels = await deps.listSalesChannels()
      toolCallsTrace.push({ name: "list_sales_channels", args_summary: `channels:${channels.length}`, ok: true, duration_ms: 1 })
      for (const ch of channels.slice(0, 4)) {
        const rep = await deps.runAnalytics({ ...defaultParams, sales_channel_id: ch.id })
        snapshots.push({ label: ch.name, report: rep })
        toolCallsTrace.push({
          name: "query_sales_analytics",
          args_summary: JSON.stringify({ ...defaultParams, sales_channel_id: ch.id }),
          ok: true,
          duration_ms: 1,
        })
      }
    }
    if (!snapshots.length) {
      await execTool("query_sales_analytics", defaultParams)
    }
  }

  const allAnomalies = snapshots.flatMap((s) =>
    detectSalesAnomalies(s.report).map((a) => ({
      ...a,
      title: snapshots.length > 1 ? `[${s.label}] ${a.title}` : a.title,
    }))
  )
  const markdownReport = buildMarkdownReport("MyFY 经营分析简报", snapshots, allAnomalies)

  if (!answer) {
    answer = markdownReport
  }

  const trace = await recordAiTrace({
    agent: "analytics_copilot",
    sales_channel_id: input.sales_channel_id ?? null,
    provider: config.provider,
    model: config.model,
    input: question,
    output: answer,
    retrieval_hits: [],
    tool_calls: toolCallsTrace,
    guardrail_events: [],
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: totalTokens,
    latency_ms: Date.now() - started,
    status: "ok",
  })

  return {
    answer,
    markdown_report: markdownReport,
    anomalies: allAnomalies,
    snapshots,
    trace_id: trace.id,
    provider: config.provider,
    model: config.model,
    guardrail_blocked: false,
  }
}

export function buildEmptyReport(params: Record<string, string>, orders: Order[] = []): AnalyticsReport {
  return aggregate(orders, filters(params))
}
