"use client"

import { useState } from "react"
import { HttpTypes } from "@medusajs/types"
import { isManual } from "@lib/constants"
import { placeOrder } from "@lib/data/cart"
import { Button } from "@modules/common/components/ui"
import ErrorMessage from "../error-message"

export default function PaymentButton({ cart }: { cart: HttpTypes.StoreCart }) {
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const session = cart.payment_collection?.payment_sessions?.find(
    (s) => s.status === "pending" && isManual(s.provider_id)
  )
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
        Place order
      </Button>
      <ErrorMessage error={error} data-testid="manual-payment-error-message" />
    </>
  )
}
