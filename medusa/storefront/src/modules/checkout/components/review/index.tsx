"use client"

import { Heading, Text, clx } from "@modules/common/components/ui"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { checkoutSelection, type PaymentMethods } from "@lib/checkout/payment"
import { checkoutText } from "@lib/checkout/copy"
import { useShopLanguage } from "@lib/market/context"
import PaymentButton from "../payment-button"
import { useParams, useSearchParams } from "next/navigation"
import { HttpTypes } from "@medusajs/types"

const Review = ({ cart, availablePaymentMethods }: { cart: HttpTypes.StoreCart; availablePaymentMethods: PaymentMethods }) => {
  const searchParams = useSearchParams()
  const isOpen = searchParams.get("step") === "review"
  const language = useShopLanguage()
  const country = useParams<{ countryCode: string }>().countryCode
  const selection = checkoutSelection(cart, availablePaymentMethods, country)

  const paidByGiftcard = !!(
    (cart as unknown as Record<string, unknown>)?.gift_cards &&
    ((cart as unknown as Record<string, unknown>)?.gift_cards as unknown[])
      ?.length > 0 &&
    cart?.total === 0
  )

  const previousStepsCompleted =
    cart.shipping_address &&
    (cart.shipping_methods?.length ?? 0) > 0 &&
    (selection || paidByGiftcard)

  return (
    <div className="bg-white">
      <div className="flex flex-row items-center justify-between mb-6">
        <Heading
          level="h2"
          className={clx(
            "flex flex-row text-3xl-regular gap-x-2 items-baseline",
            {
              "opacity-50 pointer-events-none select-none": !isOpen,
            }
          )}
        >
          {checkoutText(language, "review")}
        </Heading>
      </div>
      {isOpen && !selection && !paidByGiftcard && (
        <div className="text-sm text-grey-60 space-y-2">
          <p>{checkoutText(language, "changed")}</p>
          <LocalizedClientLink href="/checkout?step=payment" className="underline text-shop-primary">
            {checkoutText(language, "choose")}
          </LocalizedClientLink>
        </div>
      )}
      {isOpen && previousStepsCompleted && (
        <div className="flex flex-col gap-5">
          {selection?.kind === "alipay" && (
            <div className="rounded-xl border border-[#1677ff]/30 bg-[#1677ff]/5 p-4 text-sm text-grey-80 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="font-semibold text-[#0958d9]">
                  {checkoutText(language, "cashier")}
                </span>
                <span className="font-bold text-base text-grey-90">{checkoutText(language, "due")}: {selection.amount} CNY</span>
              </div>
              <p className="text-xs text-grey-60">
                {checkoutText(language, "after")}
              </p>
            </div>
          )}

          <Text className="text-xs text-grey-60 leading-5">
            By placing this order, you agree to Forlz North&apos;s{" "}
            <LocalizedClientLink href="/terms" className="underline text-shop-primary">
              Terms of Service
            </LocalizedClientLink>
            ,{" "}
            <LocalizedClientLink href="/shipping" className="underline text-shop-primary">
              Shipping Policy
            </LocalizedClientLink>
            , and{" "}
            <LocalizedClientLink href="/returns" className="underline text-shop-primary">
              30-Day Returns &amp; 2-Year Warranty
            </LocalizedClientLink>
            . Free order edits or cancellation available within 24 hours.
          </Text>

          <PaymentButton cart={cart} availablePaymentMethods={availablePaymentMethods} />
        </div>
      )}
    </div>
  )
}

export default Review
