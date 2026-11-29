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
  convertAmountToCny,
  isAlipayLiveConfigured,
  queryAlipayTrade,
  refundAlipayTrade,
  verifyAlipayRsa2,
  verifyDemoWebhook,
} from "./crypto"
import {
  getAlipayTrade,
  isAlipayTradePaid,
  recordAlipayNotifyIdempotency,
  upsertAlipayTrade,
} from "./trade-store"

function toAmountNumber(amount: unknown): number {
  const n = Number(amount ?? 0)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

function buildReturnUrlWithContext(
  baseReturnUrl: string | undefined,
  cartId?: string,
  countryCode?: string
): string | undefined {
  if (!baseReturnUrl) return undefined
  try {
    const u = new URL(baseReturnUrl)
    if (cartId && !u.searchParams.has("cart_id")) u.searchParams.set("cart_id", cartId)
    if (countryCode && !u.searchParams.has("country_code")) {
      u.searchParams.set("country_code", countryCode.toLowerCase())
    }
    return u.toString()
  } catch {
    return baseReturnUrl
  }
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
    const amountNum = toAmountNumber(input.amount)
    const currencyCode = String(input.currency_code || "usd").toLowerCase()
    const inputData = (input.data ?? {}) as Record<string, unknown>
    const cartId = typeof inputData.cart_id === "string" ? inputData.cart_id : undefined
    const countryCode = typeof inputData.country_code === "string" ? inputData.country_code : "us"
    const requestedReturnUrl =
      typeof inputData.return_url === "string" && inputData.return_url.startsWith("https://")
        ? inputData.return_url
        : this.options_.returnUrl
    const returnUrl = buildReturnUrlWithContext(requestedReturnUrl, cartId, countryCode)

    const { cnyAmount, exchangeRate } = convertAmountToCny(amountNum, currencyCode, this.options_)
    const subject = `Forlz North Order ${id}`

    const pageBuilt = buildAlipayPagePayUrl({
      outTradeNo: id,
      totalAmount: cnyAmount,
      subject,
      config: this.options_,
      returnUrl,
      method: "alipay.trade.page.pay",
    })
    const wapBuilt = buildAlipayPagePayUrl({
      outTradeNo: id,
      totalAmount: cnyAmount,
      subject,
      config: this.options_,
      returnUrl,
      method: "alipay.trade.wap.pay",
    })

    await upsertAlipayTrade({
      out_trade_no: id,
      cart_id: cartId ?? null,
      country_code: countryCode,
      trade_status: "WAIT_BUYER_PAY",
      cny_amount: cnyAmount,
      original_amount: amountNum,
      currency_code: currencyCode,
      exchange_rate: exchangeRate,
    })

    return {
      id,
      status: PaymentSessionStatus.PENDING,
      data: {
        id,
        out_trade_no: id,
        cart_id: cartId ?? null,
        country_code: countryCode,
        amount: amountNum,
        currency_code: currencyCode,
        cny_amount: cnyAmount,
        exchange_rate: exchangeRate,
        mode: pageBuilt.mode,
        pay_url: pageBuilt.payUrl,
        wap_pay_url: wapBuilt.payUrl,
        return_url: returnUrl ?? null,
        status: "pending",
        refunded_amount: 0,
        created_at: new Date().toISOString(),
      },
    }
  }

  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const data = { ...(input.data ?? {}) }
    const outTradeNo = String(data.out_trade_no ?? data.id ?? "")
    const mode = String(data.mode ?? "demo_simulator")

    // Live Alipay production/sandbox mode: require verified payment via notify_url or alipay.trade.query
    if (isAlipayLiveConfigured(this.options_) && mode !== "demo_simulator") {
      let trade = outTradeNo ? await getAlipayTrade(outTradeNo) : null
      if (!trade || !isAlipayTradePaid(trade.trade_status)) {
        const queried = await queryAlipayTrade({
          outTradeNo,
          tradeNo: typeof data.trade_no === "string" ? data.trade_no : undefined,
          config: this.options_,
        }).catch(() => ({ ok: false as const, tradeStatus: undefined, tradeNo: undefined, totalAmount: undefined }))

        if (queried.ok && isAlipayTradePaid(queried.tradeStatus)) {
          trade = await upsertAlipayTrade({
            out_trade_no: outTradeNo,
            trade_no: queried.tradeNo ?? null,
            trade_status: queried.tradeStatus!,
            cny_amount: queried.totalAmount ?? String(data.cny_amount ?? "0.00"),
            verified_source: "authorize_query",
          })
        }
      }

      if (trade && isAlipayTradePaid(trade.trade_status)) {
        const now = new Date().toISOString()
        return {
          status: PaymentSessionStatus.CAPTURED,
          data: {
            ...data,
            trade_no: trade.trade_no,
            trade_status: trade.trade_status,
            status: "captured",
            authorized_at: now,
            captured_at: now,
          },
        }
      }

      return {
        status: PaymentSessionStatus.ERROR,
        data: {
          ...data,
          status: "unpaid",
          error: "Alipay payment has not been confirmed yet. Please complete payment in Alipay cashier.",
        },
      }
    }

    // Demo simulator fallback (when ALIPAY_APP_ID / RSA2 keys are not yet configured)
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
    const total = Number(data.amount ?? 0)
    const refunded = Math.min(total || prior + delta, prior + delta)
    const outRequestNo = `ref_${Date.now()}_${randomBytes(3).toString("hex")}`

    let alipayRefundCode: string | undefined
    if (isAlipayLiveConfigured(this.options_) && String(data.mode ?? "") !== "demo_simulator") {
      const outTradeNo = String(data.out_trade_no ?? data.id ?? "")
      const currencyCode = String(data.currency_code ?? "usd")
      const { cnyAmount } = convertAmountToCny(delta, currencyCode, this.options_)
      const res = await refundAlipayTrade({
        outTradeNo,
        tradeNo: typeof data.trade_no === "string" ? data.trade_no : undefined,
        refundAmount: cnyAmount,
        outRequestNo,
        refundReason: "Forlz North refund",
        config: this.options_,
      })
      if (!res.ok) {
        throw new Error(`Alipay refund failed: ${res.subMsg || res.msg || "unknown error"}`)
      }
      alipayRefundCode = res.code
    }

    const refunds = Array.isArray(data.refunds) ? [...data.refunds] : []
    refunds.push({
      id: outRequestNo,
      amount: delta,
      at: new Date().toISOString(),
      ...(alipayRefundCode ? { alipay_code: alipayRefundCode } : {}),
    })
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
      unpaid: PaymentSessionStatus.PENDING,
    }
    return { status: map[status] ?? PaymentSessionStatus.PENDING, data: input.data }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    return { data: { ...(input.data ?? {}) } }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    const prev = { ...(input.data ?? {}) }
    const outTradeNo = String(prev.out_trade_no ?? prev.id ?? `ali_${Date.now()}`)
    const amountNum = toAmountNumber(input.amount)
    const currencyCode = String(input.currency_code || prev.currency_code || "usd").toLowerCase()
    const cartId = typeof prev.cart_id === "string" ? prev.cart_id : undefined
    const countryCode = typeof prev.country_code === "string" ? prev.country_code : "us"
    const returnUrl = buildReturnUrlWithContext(
      typeof prev.return_url === "string" ? prev.return_url : this.options_.returnUrl,
      cartId,
      countryCode
    )

    const { cnyAmount, exchangeRate } = convertAmountToCny(amountNum, currencyCode, this.options_)
    const subject = `Forlz North Order ${outTradeNo}`
    const pageBuilt = buildAlipayPagePayUrl({
      outTradeNo,
      totalAmount: cnyAmount,
      subject,
      config: this.options_,
      returnUrl,
      method: "alipay.trade.page.pay",
    })
    const wapBuilt = buildAlipayPagePayUrl({
      outTradeNo,
      totalAmount: cnyAmount,
      subject,
      config: this.options_,
      returnUrl,
      method: "alipay.trade.wap.pay",
    })

    await upsertAlipayTrade({
      out_trade_no: outTradeNo,
      cart_id: cartId ?? null,
      country_code: countryCode,
      cny_amount: cnyAmount,
      original_amount: amountNum,
      currency_code: currencyCode,
      exchange_rate: exchangeRate,
    })

    return {
      data: {
        ...prev,
        amount: amountNum,
        currency_code: currencyCode,
        cny_amount: cnyAmount,
        exchange_rate: exchangeRate,
        mode: pageBuilt.mode,
        pay_url: pageBuilt.payUrl,
        wap_pay_url: wapBuilt.payUrl,
        return_url: returnUrl ?? null,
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
    if (!sessionId || !(await recordAlipayNotifyIdempotency(`${sessionId}:${notifyId}`))) {
      return { action: PaymentActions.NOT_SUPPORTED }
    }

    const amount = Number(raw.total_amount ?? raw.amount ?? 0)
    if (isAlipayTradePaid(tradeStatus)) {
      await upsertAlipayTrade({
        out_trade_no: sessionId,
        trade_no: raw.trade_no ? String(raw.trade_no) : null,
        trade_status: tradeStatus,
        cny_amount: amount.toFixed(2),
        verified_source: "medusa_webhook",
      })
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
