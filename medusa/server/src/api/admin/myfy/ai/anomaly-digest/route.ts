import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { buildMarkdownReport, detectSalesAnomalies } from "../../../../../ai/analytics-copilot"
import { recordAiTrace } from "../../../../../ai/trace"
import { queryAnalyticsSnapshot } from "../analytics-copilot/route"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const started = Date.now()
  const body = (req.body ?? {}) as { from?: string; to?: string; tz?: string; email?: string }

  try {
    const report = await queryAnalyticsSnapshot(req.scope, {
      ...(body.from ? { from: body.from } : {}),
      ...(body.to ? { to: body.to } : {}),
      ...(body.tz ? { tz: body.tz } : {}),
    })
    const anomalies = detectSalesAnomalies(report)
    const markdown = buildMarkdownReport(
      "MyFY 定时经营异常巡检日报",
      [{ label: "All Shops", report }],
      anomalies
    )

    let emailDispatched = false
    let webhookDispatched = false
    const targetEmail = body.email || process.env.ADMIN_EMAIL
    if (process.env.MAILPIT_HOST && targetEmail) {
      try {
        const notifications = req.scope.resolve(Modules.NOTIFICATION)
        await notifications.createNotifications({
          to: targetEmail,
          channel: "email",
          template: "analytics-anomaly-digest",
          data: {
            window: `${report.filters.from} ~ ${report.filters.to}`,
            summary: markdown,
          },
        })
        emailDispatched = true
      } catch {}
    }

    if (process.env.AI_DIGEST_WEBHOOK_URL) {
      try {
        const resp = await fetch(process.env.AI_DIGEST_WEBHOOK_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ msg_type: "text", content: { text: markdown } }),
          signal: AbortSignal.timeout(5000),
        })
        webhookDispatched = resp.ok
      } catch {}
    }

    const trace = await recordAiTrace({
      agent: "anomaly_digest",
      sales_channel_id: null,
      provider: "rule-engine",
      model: "anomaly-detector-v1",
      input: `digest ${report.filters.from}..${report.filters.to}`,
      output: markdown,
      retrieval_hits: [],
      tool_calls: [
        {
          name: "detect_sales_anomalies",
          args_summary: `anomalies:${anomalies.length},email:${emailDispatched},webhook:${webhookDispatched}`,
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
      window: `${report.filters.from} ~ ${report.filters.to}`,
      anomalies,
      markdown,
      email_dispatched: emailDispatched,
      webhook_dispatched: webhookDispatched,
      trace_id: trace.id,
    })
  } catch (err) {
    res.status(400).json({ message: (err as Error).message })
  }
}
