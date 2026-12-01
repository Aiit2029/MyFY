"use client"

import { useState } from "react"
import { useParams, useRouter } from "next/navigation"
import type { HttpTypes } from "@medusajs/types"
import { checkoutAddressReady, checkoutSelection, type PaymentMethods } from "@lib/checkout/payment"
import { checkoutText } from "@lib/checkout/copy"
import { useShopLanguage } from "@lib/market/context"
import { placeOrder, prepareAlipayRedirect } from "@lib/data/cart"
import { Button } from "@modules/common/components/ui"
import ErrorMessage from "../error-message"

export default function PaymentButton({ cart, availablePaymentMethods }: { cart: HttpTypes.StoreCart; availablePaymentMethods: PaymentMethods }) {
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const language = useShopLanguage()
  const router = useRouter()
  const country = useParams<{ countryCode: string }>().countryCode
  const selection = checkoutSelection(cart, availablePaymentMethods, country)
  const notReady = !checkoutAddressReady(cart) || !selection

  const submit = async () => {
    if (submitting || notReady || !selection) return
    setSubmitting(true)
    setError(null)
    try {
      if (selection.kind === "alipay") {
        const device = window.innerWidth < 768 ? "mobile" : "desktop"
        const url = await prepareAlipayRedirect(selection.trade, selection.amount, country, device)
        if (!url || url !== selection[device]) {
          setError(checkoutText(language, "changed"))
          router.refresh()
        } else {
          window.location.assign(url)
        }
        return
      }
      if (selection.kind === "manual") {
        await placeOrder(selection.session.id)
        setError(checkoutText(language, "failed"))
      }
    } catch {
      setError(checkoutText(language, "failed"))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Button
        onClick={submit}
        disabled={notReady}
        aria-describedby={notReady ? "payment-readiness-help" : undefined}
        isLoading={submitting}
        size="large"
        className={selection?.kind === "alipay" ? "w-full h-12 rounded-xl bg-[#1677ff] hover:bg-[#0958d9] text-white font-semibold" : "w-full h-12 rounded-xl"}
        data-testid="submit-order-button"
      >
        {selection?.kind === "alipay"
          ? checkoutText(language, "pay").replace("{amount}", `${selection.amount} CNY`)
          : checkoutText(language, selection?.kind === "manual" ? "submit" : "choose")}
      </Button>
      {notReady && <p id="payment-readiness-help" className="text-sm text-grey-60">
        {checkoutText(language, checkoutAddressReady(cart) ? "changed" : "incomplete")}
      </p>}
      <ErrorMessage error={error} data-testid="payment-error-message" />
    </div>
  )
}
