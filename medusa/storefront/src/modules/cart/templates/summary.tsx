"use client"

import { Button, Heading } from "@modules/common/components/ui"

import CartTotals from "@modules/common/components/cart-totals"
import Divider from "@modules/common/components/divider"
import DiscountCode from "@modules/checkout/components/discount-code"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { HttpTypes } from "@medusajs/types"
import { useShopLanguage } from "@lib/market/context"
import { checkoutText } from "@lib/checkout/copy"

type SummaryProps = {
  cart: HttpTypes.StoreCart
  checkoutPaused: boolean
}

function getCheckoutStep(cart: HttpTypes.StoreCart) {
  if (!cart?.shipping_address?.address_1 || !cart.email) {
    return "address"
  } else if (!cart?.shipping_methods?.length) {
    return "delivery"
  } else {
    return "payment"
  }
}

const Summary = ({ cart, checkoutPaused }: SummaryProps) => {
  const step = getCheckoutStep(cart)
  const language = useShopLanguage()

  return (
    <div className="flex flex-col gap-y-4">
      <Heading level="h2" className="text-[2rem] leading-[2.75rem]">
        Summary
      </Heading>
      <DiscountCode cart={cart} />
      <Divider />
      <CartTotals totals={cart} />
      {checkoutPaused ? <p role="status" className="text-sm text-grey-70">{checkoutText(language, "paused")}</p> : <LocalizedClientLink
        href={"/checkout?step=" + step}
        data-testid="checkout-button"
      >
        <Button className="w-full h-10">Continue to {step}</Button>
      </LocalizedClientLink>}
      {!checkoutPaused && step !== "address" && (
        <p className="text-sm text-grey-60">
          Your address is saved. You can{" "}
          <LocalizedClientLink href="/checkout?step=address" className="underline">
            edit your address
          </LocalizedClientLink>{" "}
          before placing your order.
        </p>
      )}
    </div>
  )
}

export default Summary
