import { createHash } from "node:crypto"
import { AbstractPaymentProvider, PaymentActions, PaymentSessionStatus } from "@medusajs/framework/utils"
import type { AuthorizePaymentInput, AuthorizePaymentOutput, CancelPaymentInput, CancelPaymentOutput, CapturePaymentInput, CapturePaymentOutput, DeletePaymentInput, DeletePaymentOutput, GetPaymentStatusInput, GetPaymentStatusOutput, InitiatePaymentInput, InitiatePaymentOutput, ProviderWebhookPayload, RefundPaymentInput, RefundPaymentOutput, RetrievePaymentInput, RetrievePaymentOutput, UpdatePaymentInput, UpdatePaymentOutput, WebhookActionResult } from "@medusajs/framework/types"
import { buildAlipayPagePayUrl, convertAmountToCny, isAlipayLiveConfigured, refundAlipayTrade, type AlipayConfig } from "./crypto"
import { activeBinding, confirmed, merchantOwns, resolveStoreReturn } from "./settlement"
import { binding, confirmRefund, getTrade, quote, reserveRefund, type LiveTrade } from "./trade-store"

const mode = "alipay_production"

function sourceAmount(value: unknown) {
  const amount = Number(value && typeof value === "object" && "value" in value ? value.value : value)
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Invalid payment amount")
  return amount
}

export class AlipayPaymentService extends AbstractPaymentProvider<AlipayConfig> {
  static identifier = "alipay-sandbox"
  constructor(container: Record<string,unknown>, private readonly merchant: AlipayConfig = {}) { super(container, merchant) }

  private details(row: LiveTrade, returnUrl: string) {
    const request = { outTradeNo: row.out_trade_no, totalAmount: row.cny_amount, subject: `Forlz order ${row.out_trade_no}`, returnUrl, config: this.merchant }
    return { id: row.out_trade_no, out_trade_no: row.out_trade_no, session_id: row.session_id, cart_id: row.cart_id, country_code: row.country_code,
      amount: Number(row.amount), currency_code: row.currency_code, cny_amount: row.cny_amount, exchange_rate: Number(row.exchange_rate), mode,
      pay_url: buildAlipayPagePayUrl({ ...request, method: "alipay.trade.page.pay" }).payUrl,
      wap_pay_url: buildAlipayPagePayUrl({ ...request, method: "alipay.trade.wap.pay" }).payUrl, return_url: returnUrl, status: "pending" }
  }

  private async lookup(data: Record<string,unknown> | undefined) {
    if (!data || data.mode !== mode || !isAlipayLiveConfigured(this.merchant)) return null
    const row = await getTrade(data.out_trade_no)
    return merchantOwns(row, this.merchant) && row.session_id === data.session_id && row.cart_id === data.cart_id ? row : null
  }

  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    if (!isAlipayLiveConfigured(this.merchant)) throw new Error("Alipay production checkout is unavailable")
    const session = await binding(input.data?.session_id)
    if (!session || sourceAmount(input.amount) !== Number(session.amount) || input.currency_code !== session.currency_code) throw new Error("Alipay cannot verify this checkout session")
    const returnUrl = resolveStoreReturn(session, this.merchant)
    if ((input.data?.cart_id && input.data.cart_id !== session.cart_id) || (input.data?.return_url && input.data.return_url !== returnUrl)) throw new Error("Alipay storefront does not match this cart")
    const converted = convertAmountToCny(Number(session.amount), session.currency_code, this.merchant)
    const row = await quote(session, this.merchant.appId!, this.merchant.sellerId!, converted.cnyAmount, converted.exchangeRate)
    return { id: row.out_trade_no, status: PaymentSessionStatus.PENDING, data: this.details(row, returnUrl) }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    const row = await this.lookup(input.data)
    if (!row || row.trade_no || !await activeBinding(row) || Number(row.amount) !== sourceAmount(input.amount) || input.currency_code !== row.currency_code) throw new Error("Please select Alipay again for the current total")
    return { data: this.details(row, resolveStoreReturn(row, this.merchant)), status: PaymentSessionStatus.PENDING }
  }

  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const row = await this.lookup(input.data)
    if (row && input.context?.idempotency_key === row.session_id && await activeBinding(row, true)) {
      const paid = await confirmed(row, this.merchant)
      if (paid) return { status: PaymentSessionStatus.CAPTURED, data: { ...input.data, trade_no: paid.trade_no, status: "captured" } }
      return { status: PaymentSessionStatus.PENDING, data: { ...input.data, status: "pending" } }
    }
    return { status: PaymentSessionStatus.ERROR, data: { ...input.data, status: "unconfirmed" } }
  }

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const row = await this.lookup(input.data)
    if (!row?.trade_no) throw new Error("Alipay settlement not confirmed")
    return { data: { ...input.data, trade_no: row.trade_no, status: "captured" } }
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const row = await this.lookup(input.data), requestKey = input.context?.idempotency_key
    if (!row?.trade_no || !requestKey) throw new Error("Cannot refund an unverified payment or a request without an identifier")
    const id = `r_${createHash("sha256").update(`${row.out_trade_no}:${requestKey}`).digest("hex").slice(0,48)}`
    const refund = await reserveRefund(row, id, sourceAmount(input.amount))
    if (!refund.confirmed) {
      const result = await refundAlipayTrade({ config: this.merchant, outTradeNo: row.out_trade_no, tradeNo: row.trade_no, outRequestNo: id, refundAmount: refund.cny_amount, expectedRefundFee: refund.cumulative_cny })
      if (!result.ok) throw new Error("Refund not confirmed; reconcile the same refund reference before retrying")
      await confirmRefund(id)
    }
    return { data: { ...input.data, last_refund_id: id } }
  }

  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    const row = await this.lookup(input.data)
    if (row?.trade_no) throw new Error("A settled Alipay payment requires a confirmed refund")
    return { data: { ...input.data, status: "canceled" } }
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    const row = await this.lookup(input.data)
    if (row?.trade_no && !row.order_id) throw new Error("Confirm the received Alipay payment before replacing its session")
    return { data: { ...input.data } }
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const row = await this.lookup(input.data)
    return { status: !row ? PaymentSessionStatus.ERROR : row.trade_no ? PaymentSessionStatus.CAPTURED : PaymentSessionStatus.PENDING, data: input.data }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> { return { data: { ...input.data } } }
  async getWebhookActionAndData(_payload: ProviderWebhookPayload["payload"]): Promise<WebhookActionResult> { return { action: PaymentActions.NOT_SUPPORTED } }
}
