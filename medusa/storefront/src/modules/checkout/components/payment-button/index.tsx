"use client"

import { useState } from "react"
import { HttpTypes } from "@medusajs/types"
import { isAlipay, isManual } from "@lib/constants"
import { placeOrder } from "@lib/data/cart"
import { Button } from "@modules/common/components/ui"
import ErrorMessage from "../error-message"

export default function PaymentButton({ cart }: { cart: HttpTypes.StoreCart }) {
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const session = cart.payment_collection?.payment_sessions?.find(
    (s) => s.status === "pending" && (isManual(s.provider_id) || isAlipay(s.provider_id))
  )

  const sessionData = (session?.data ?? {}) as Record<string, unknown>
  const alipayPayUrl =
    session && isAlipay(session.provider_id) && typeof sessionData.pay_url === "string"
      ? sessionData.pay_url
      : null
  const alipayWapUrl =
    session && isAlipay(session.provider_id) && typeof sessionData.wap_pay_url === "string"
      ? sessionData.wap_pay_url
      : null
  const alipayMode = typeof sessionData.mode === "string" ? sessionData.mode : "demo_simulator"
  const cnyAmount = typeof sessionData.cny_amount === "string" ? sessionData.cny_amount : null
  const outTradeNo = typeof sessionData.out_trade_no === "string" ? sessionData.out_trade_no : null

  const notReady =
    !session ||
    !cart.shipping_address ||
    !cart.billing_address ||
    !cart.email ||
    !cart.shipping_methods?.length

  const submit = async () => {
    setSubmitting(true)
    setError(null)
    try {
      // Live Alipay Production or Sandbox: redirect straight to Alipay's official cashier.
      // Order completion happens ONLY after verified payment via /alipay/notify or /checkout/alipay-return!
      if (alipayPayUrl && (alipayMode === "alipay_production" || alipayMode === "alipay_sandbox")) {
        if (typeof window !== "undefined") {
          try {
            window.sessionStorage.setItem(
              "myfy_pending_alipay",
              JSON.stringify({
                cart_id: cart.id,
                out_trade_no: outTradeNo,
                cny_amount: cnyAmount,
              })
            )
          } catch {}
          const isMobile = window.innerWidth < 768
          window.location.assign(isMobile && alipayWapUrl ? alipayWapUrl : alipayPayUrl)
          return
        }
      }

      // Manual invoice or Alipay simulator fallback when ALIPAY_APP_ID is not yet configured
      await placeOrder()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to process checkout right now.")
      setSubmitting(false)
    }
  }

  const buttonLabel = (() => {
    if (!session || !isAlipay(session.provider_id)) return "Place Order"
    if (alipayPayUrl && alipayMode === "alipay_production") {
      return cnyAmount ? `Pay ¥${cnyAmount} with Alipay` : "Pay with Alipay"
    }
    if (alipayPayUrl && alipayMode === "alipay_sandbox") {
      return cnyAmount ? `Pay ¥${cnyAmount} via Alipay Sandbox` : "Pay with Alipay Sandbox"
    }
    return cnyAmount
      ? `Complete Order · Alipay Simulator (¥${cnyAmount})`
      : "Complete Order (Alipay Simulator)"
  })()

  return (
    <div className="flex flex-col gap-3">
      <Button
        onClick={submit}
        disabled={notReady}
        aria-describedby={notReady ? "payment-readiness-help" : undefined}
        isLoading={submitting}
        size="large"
        className={
          session && isAlipay(session.provider_id)
            ? "w-full h-12 rounded-xl bg-[#1677ff] hover:bg-[#0958d9] text-white font-semibold"
            : "w-full h-12 rounded-xl"
        }
        data-testid="submit-order-button"
      >
        {buttonLabel}
      </Button>
      {notReady && (
        <p id="payment-readiness-help" className="text-sm text-grey-60">
          Complete your address and email, delivery selection, and payment method before placing your order.
        </p>
      )}
      <ErrorMessage error={error} data-testid="manual-payment-error-message" />
    </div>
  )
}
