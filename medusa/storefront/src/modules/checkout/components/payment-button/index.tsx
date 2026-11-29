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
  const alipayPayUrl =
    session && isAlipay(session.provider_id) && typeof session.data?.pay_url === "string"
      ? session.data.pay_url
      : null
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
      if (alipayPayUrl) {
        window.open(alipayPayUrl, "_blank", "noopener,noreferrer")
      }
      await placeOrder()
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Unable to place TEST order"
      )
    } finally {
      setSubmitting(false)
    }
  }
  return (
    <>
      <Button
        onClick={submit}
        disabled={notReady}
        isLoading={submitting}
        size="large"
        data-testid="submit-order-button"
      >
        {session && isAlipay(session.provider_id)
          ? alipayPayUrl
            ? "Pay with Alipay Sandbox"
            : "Place order (Alipay Sandbox Demo)"
          : "Place order"}
      </Button>
      <ErrorMessage error={error} data-testid="manual-payment-error-message" />
    </>
  )
}
