import { AbstractNotificationProviderService } from "@medusajs/framework/utils"
import type { Logger, NotificationTypes } from "@medusajs/framework/types"
import { sendSmtpMail } from "./smtp"

export interface MailpitOptions {
  host?: string
  port?: number
  from?: string
}

function escapeHtml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function renderTemplate(template: string, data: Record<string, unknown>): { subject: string; html: string } {
  if (template === "order-confirmation") {
    const displayId = escapeHtml(data.display_id ?? data.order_id ?? "")
    const total = escapeHtml(data.total ?? "")
    const currency = escapeHtml(String(data.currency_code ?? "USD").toUpperCase())
    const items = Array.isArray(data.items) ? (data.items as Record<string, unknown>[]) : []
    const rows = items
      .map(
        (i) =>
          `<tr><td style="padding:6px 8px;border-bottom:1px solid #eee">${escapeHtml(i.title)}</td><td style="padding:6px 8px;border-bottom:1px solid #eee">×${escapeHtml(i.quantity)}</td></tr>`
      )
      .join("")
    return {
      subject: `MyFY 订单确认 #${displayId} / Order Confirmed`,
      html: `<div style="font-family:system-ui,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#18181b">
        <h2 style="margin:0 0 12px">感谢下单 · Order #${displayId}</h2>
        <p>您的订单已创建，金额：<strong>${total} ${currency}</strong>。</p>
        ${rows ? `<table style="width:100%;border-collapse:collapse;margin:16px 0">${rows}</table>` : ""}
        <p style="color:#71717a;font-size:12px">本邮件由 MyFY Demo 经 Mailpit 交易邮件管道发送。</p>
      </div>`,
    }
  }

  if (template === "analytics-anomaly-digest") {
    const summary = escapeHtml(data.summary ?? "")
    const windowStr = escapeHtml(data.window ?? "")
    return {
      subject: `[MyFY AI 经营巡检] 异常与经营简报 (${windowStr})`,
      html: `<div style="font-family:system-ui,sans-serif;max-width:640px;margin:0 auto;padding:24px;color:#18181b">
        <h2>MyFY AI 经营巡检简报</h2>
        <p style="color:#71717a">周期：${windowStr}</p>
        <pre style="white-space:pre-wrap;background:#f4f4f5;padding:16px;border-radius:8px">${summary}</pre>
      </div>`,
    }
  }

  const subject = String(data.subject ?? `MyFY Notification (${template})`)
  const body = escapeHtml(data.message ?? data.body ?? JSON.stringify(data))
  return {
    subject,
    html: `<div style="font-family:system-ui,sans-serif;padding:20px"><p>${body}</p></div>`,
  }
}

export class MailpitNotificationService extends AbstractNotificationProviderService {
  static identifier = "mailpit"
  protected readonly logger_: Logger
  protected readonly options_: Required<MailpitOptions>

  constructor({ logger }: { logger: Logger }, options: MailpitOptions = {}) {
    super()
    this.logger_ = logger
    this.options_ = {
      host: options.host || process.env.MAILPIT_HOST || "127.0.0.1",
      port: Number(options.port || process.env.MAILPIT_PORT || 1025),
      from: options.from || process.env.MAILPIT_FROM || "orders@myfy.demo",
    }
  }

  async send(
    notification: NotificationTypes.ProviderSendNotificationDTO
  ): Promise<NotificationTypes.ProviderSendNotificationResultsDTO> {
    const rendered = renderTemplate(
      notification.template,
      (notification.data ?? {}) as Record<string, unknown>
    )
    const { messageId } = await sendSmtpMail({
      host: this.options_.host,
      port: this.options_.port,
      from: notification.from || this.options_.from,
      to: notification.to,
      subject: rendered.subject,
      html: rendered.html,
    })
    this.logger_.info(`Mailpit email sent to ${notification.to} (${notification.template}): ${messageId}`)
    return { id: messageId }
  }
}
