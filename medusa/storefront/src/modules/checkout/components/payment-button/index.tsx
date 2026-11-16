"use client"
import { isManual } from "@lib/constants"
import { placeOrder } from "@lib/data/cart"
import { Button } from "@modules/common/components/ui"
export default function PaymentButton({ cart, paymentSession }: { cart: any; paymentSession?: any }) {
  const submit = async () => { await placeOrder(cart) }
  return <Button onClick={submit} disabled={!paymentSession || !isManual(paymentSession.provider_id)} data-testid="submit-order-button">Place order</Button>
}
