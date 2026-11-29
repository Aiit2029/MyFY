import { createHash, randomBytes } from "node:crypto"
import { AbstractPaymentProvider, PaymentActions, PaymentSessionStatus } from "@medusajs/framework/utils"
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import {
  AlipayConfig,
  buildAlipayPagePayUrl,
  verifyAlipayRsa2,
  verifyDemoWebhook,
} from "./crypto"

const processedWebhooks = new Set<string>()
const MAX_PROCESSED_WEBHOOKS = 2000

function recordWebhookIdempotency(key: string): boolean {
  if (processedWebhooks.has(key)) return false
  if (processedWebhooks.size >= MAX_PROCESSED_WEBHOOKS) {
    const oldest = processedWebhooks.values().next().value
    if (oldest) processedWebhooks.delete(oldest)
  }
  processedWebhooks.add(key)
  return true
}

function toAmountString(amount: unknown): string {
  const n = Number(amount ?? 0)
  return Number.isFinite(n) && n >= 0 ? n.toFixed(2) : "0.00"
}

export class AlipaySandboxPaymentService extends AbstractPaymentProvider<AlipayConfig> {
  static identifier = "alipay-sandbox"

  protected readonly options_: AlipayConfig

  constructor(container: Record<string, unknown>, options: AlipayConfig = {}) {
    super(container, options)
    this.options_ = options
  }

  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    const id = `ali_${Date.now()}_${randomBytes(6).toString("hex")}`
    const amountStr = toAmountString(input.amount)
    const built = buildAlipayPagePayUrl({
      outTradeNo: id,
      totalAmount: amountStr,
      subject: `MyFY Order ${id}`,
      config: this.options_,
    })

    return {
      id,
      status: PaymentSessionStatus.PENDING,
      data: {
        id,
        out_trade_no: id,
        amount: Number(amountStr),
        currency_code: input.currency_code,
        mode: built.mode,
        pay_url: built.payUrl,
        status: "pending",
        refunded_amount: 0,
        created_at: new Date().toISOString(),
      },
    }
  }

  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const data = { ...(input.data ?? {}) }
    const simulatedOutcome = String(data.simulate_outcome ?? "authorized")
    if (simulatedOutcome === "failed") {
      return {
        status: PaymentSessionStatus.ERROR,
        data: { ...data, status: "failed", authorized_at: null },
      }
    }
    const tradeNo = String(data.trade_no ?? `2026${Date.now()}${randomBytes(3).toString("hex")}`)
    const autoCapture = simulatedOutcome === "captured"
    return {
      status: autoCapture ? PaymentSessionStatus.CAPTURED : PaymentSessionStatus.AUTHORIZED,
      data: {
        ...data,
        trade_no: tradeNo,
        status: autoCapture ? "captured" : "authorized",
        authorized_at: new Date().toISOString(),
        ...(autoCapture ? { captured_at: new Date().toISOString() } : {}),
      },
    }
  }

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const data = { ...(input.data ?? {}) }
    return {
      data: {
        ...data,
        status: "captured",
        captured_at: new Date().toISOString(),
      },
    }
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const data = { ...(input.data ?? {}) }
    const prior = Number(data.refunded_amount ?? 0)
    const delta = Number(input.amount ?? 0)
    const refunded = Number((prior + (Number.isFinite(delta) ? delta : 0)).toFixed(2))
    const total = Number(data.amount ?? refunded)
    const refundId = `aliref_${Date.now()}_${randomBytes(4).toString("hex")}`
    const refunds = Array.isArray(data.refunds) ? [...(data.refunds as unknown[])] : []
    refunds.push({ id: refundId, amount: delta, refunded_at: new Date().toISOString() })

    return {
      data: {
        ...data,
        refunded_amount: refunded,
        status: refunded >= total ? "refunded" : "partially_refunded",
        refunds,
      },
    }
  }

  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    return {
      data: { ...(input.data ?? {}), status: "canceled", canceled_at: new Date().toISOString() },
    }
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return { data: { ...(input.data ?? {}), deleted: true } }
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const status = String(input.data?.status ?? "pending")
    const map: Record<string, PaymentSessionStatus> = {
      pending: PaymentSessionStatus.PENDING,
      authorized: PaymentSessionStatus.AUTHORIZED,
      captured: PaymentSessionStatus.CAPTURED,
      canceled: PaymentSessionStatus.CANCELED,
      failed: PaymentSessionStatus.ERROR,
    }
    return { status: map[status] ?? PaymentSessionStatus.PENDING, data: input.data }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    return { data: { ...(input.data ?? {}) } }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    const prev = { ...(input.data ?? {}) }
    const outTradeNo = String(prev.out_trade_no ?? prev.id ?? `ali_${Date.now()}`)
    const amountStr = toAmountString(input.amount)
    const built = buildAlipayPagePayUrl({
      outTradeNo,
      totalAmount: amountStr,
      subject: `MyFY Order ${outTradeNo}`,
      config: this.options_,
    })
    return {
      data: {
        ...prev,
        amount: Number(amountStr),
        currency_code: input.currency_code,
        mode: built.mode,
        pay_url: built.payUrl,
      },
    }
  }

  async getWebhookActionAndData(
    payload: ProviderWebhookPayload["payload"]
  ): Promise<WebhookActionResult> {
    const raw = (payload.data ?? {}) as Record<string, string | number | undefined>
    const signType = String(raw.sign_type ?? "")
    const verified =
      signType === "RSA2" && this.options_.alipayPublicKey
        ? verifyAlipayRsa2(raw, this.options_.alipayPublicKey)
        : this.options_.webhookSecret
          ? verifyDemoWebhook(raw, this.options_.webhookSecret)
          : false

    if (!verified) {
      return { action: PaymentActions.FAILED }
    }

    const sessionId = String(raw.out_trade_no ?? raw.session_id ?? "")
    const tradeStatus = String(raw.trade_status ?? "")
    const notifyId = String(
      raw.notify_id ??
        createHash("sha256").update(`${sessionId}:${tradeStatus}:${raw.trade_no ?? ""}`).digest("hex")
    )
    if (!sessionId || !recordWebhookIdempotency(`${sessionId}:${notifyId}`)) {
      return { action: PaymentActions.NOT_SUPPORTED }
    }

    const amount = Number(raw.total_amount ?? raw.amount ?? 0)
    if (tradeStatus === "TRADE_SUCCESS" || tradeStatus === "TRADE_FINISHED") {
      return {
        action: PaymentActions.SUCCESSFUL,
        data: { session_id: sessionId, amount },
      }
    }
    if (tradeStatus === "WAIT_BUYER_PAY") {
      return {
        action: PaymentActions.PENDING,
        data: { session_id: sessionId, amount },
      }
    }
    if (tradeStatus === "TRADE_CLOSED") {
      return {
        action: PaymentActions.CANCELED,
        data: { session_id: sessionId, amount },
      }
    }
    return { action: PaymentActions.NOT_SUPPORTED }
  }
}
