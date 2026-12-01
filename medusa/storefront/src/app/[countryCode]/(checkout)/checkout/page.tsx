import { retrieveCheckoutCart } from "@lib/data/checkout-cart"
import { retrieveCustomer } from "@lib/data/customer"
import PaymentWrapper from "@modules/checkout/components/payment-wrapper"
import CheckoutForm from "@modules/checkout/templates/checkout-form"
import CheckoutSummary from "@modules/checkout/templates/checkout-summary"
import { Metadata } from "next"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { isCheckoutPaused } from "@lib/checkout/availability"
import { getShopLanguage } from "@lib/market/server"
import CheckoutPaused from "@modules/checkout/components/checkout-paused"

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
}

export default async function Checkout() {
  if (isCheckoutPaused()) return <CheckoutPaused language={await getShopLanguage()} />
  const cart = await retrieveCheckoutCart(true)

  if (!cart) {
    return <div className="content-container py-12"><h1>Your cart is empty</h1><LocalizedClientLink href="/cart">Back to cart</LocalizedClientLink></div>
  }

  const customer = await retrieveCustomer()

  return (
    <div className="grid grid-cols-1 small:grid-cols-[1fr_416px] content-container gap-x-40 py-12">
      <PaymentWrapper cart={cart}>
        <CheckoutForm cart={cart} customer={customer} />
      </PaymentWrapper>
      <CheckoutSummary cart={cart} />
    </div>
  )
}
