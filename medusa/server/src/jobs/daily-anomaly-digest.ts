import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { buildMarkdownReport, detectSalesAnomalies } from "../ai/analytics-copilot"
import { recordAiTrace } from "../ai/trace"
import { queryAnalyticsSnapshot } from "../api/admin/myfy/ai/analytics-copilot/route"

export default async function dailyAnomalyDigestJob(container: MedusaContainer) {
  if (process.env.AI_DIGEST_CRON_ENABLED !== "true") return

  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const started = Date.now()

  try {
    const report = await queryAnalyticsSnapshot(container, {})
    const anomalies = detectSalesAnomalies(report)
    const markdown = buildMarkdownReport(
      "MyFY 每日经营异常自动巡检",
      [{ label: "All Shops", report }],
      anomalies
    )

    let emailSent = false
    const targetEmail = process.env.ADMIN_EMAIL
    if (process.env.MAILPIT_HOST && targetEmail) {
      const notifications = container.resolve(Modules.NOTIFICATION)
      await notifications.createNotifications({
        to: targetEmail,
        channel: "email",
        template: "analytics-anomaly-digest",
        data: {
          window: `${report.filters.from} ~ ${report.filters.to}`,
          summary: markdown,
        },
      })
      emailSent = true
    }

    let webhookSent = false
    if (process.env.AI_DIGEST_WEBHOOK_URL) {
      const resp = await fetch(process.env.AI_DIGEST_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ msg_type: "text", content: { text: markdown } }),
        signal: AbortSignal.timeout(5000),
      })
      webhookSent = resp.ok
    }

    await recordAiTrace({
      agent: "anomaly_digest",
      sales_channel_id: null,
      provider: "scheduled-job",
      model: "anomaly-detector-v1",
      input: `cron:${report.filters.from}..${report.filters.to}`,
      output: markdown,
      retrieval_hits: [],
      tool_calls: [
        {
          name: "daily_anomaly_digest_cron",
          args_summary: `anomalies:${anomalies.length},email:${emailSent},webhook:${webhookSent}`,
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

    logger.info(
      `Daily anomaly digest completed: ${anomalies.length} alerts, email=${emailSent}, webhook=${webhookSent}`
    )
  } catch (err) {
    logger.warn(`Daily anomaly digest failed: ${(err as Error).message}`)
  }
}

export const config = {
  name: "myfy-daily-anomaly-digest",
  schedule: "0 9 * * *",
}
