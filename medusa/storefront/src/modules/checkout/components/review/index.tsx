"use client"

import { Heading, Text, clx } from "@modules/common/components/ui"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { isAlipay } from "@lib/constants"
import PaymentButton from "../payment-button"
import { useSearchParams } from "next/navigation"
import { HttpTypes } from "@medusajs/types"

const Review = ({ cart }: { cart: HttpTypes.StoreCart }) => {
  const searchParams = useSearchParams()
  const isOpen = searchParams.get("step") === "review"

  const paidByGiftcard = !!(
    (cart as unknown as Record<string, unknown>)?.gift_cards &&
    ((cart as unknown as Record<string, unknown>)?.gift_cards as unknown[])
      ?.length > 0 &&
    cart?.total === 0
  )

  const previousStepsCompleted =
    cart.shipping_address &&
    (cart.shipping_methods?.length ?? 0) > 0 &&
    (cart.payment_collection || paidByGiftcard)

  const activeSession = cart.payment_collection?.payment_sessions?.find(
    (s) => s.status === "pending"
  )
  const alipaySelected = isAlipay(activeSession?.provider_id)
  const alipayMode = typeof activeSession?.data?.mode === "string" ? activeSession.data.mode : null
  const cnyAmount =
    typeof activeSession?.data?.cny_amount === "string" ? activeSession.data.cny_amount : null
  const exchangeRate =
    typeof activeSession?.data?.exchange_rate === "number"
      ? activeSession.data.exchange_rate
      : null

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
          Review &amp; Pay
        </Heading>
      </div>
      {isOpen && previousStepsCompleted && (
        <div className="flex flex-col gap-5">
          {alipaySelected && (
            <div className="rounded-xl border border-[#1677ff]/30 bg-[#1677ff]/5 p-4 text-sm text-grey-80 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="font-semibold text-[#0958d9]">
                  {alipayMode === "alipay_production"
                    ? "Alipay Official Cashier · 支付宝官方实付通道"
                    : alipayMode === "alipay_sandbox"
                      ? "Alipay Sandbox Cashier · 支付宝沙箱实测通道"
                      : "Alipay Gateway Ready · 签名模拟器模式"}
                </span>
                {cnyAmount && (
                  <span className="font-bold text-base text-grey-90">
                    ¥{cnyAmount} CNY
                  </span>
                )}
              </div>
              {cnyAmount && exchangeRate && exchangeRate !== 1 && (
                <p className="text-xs text-grey-60">
                  Currency settlement: {cart.currency_code?.toUpperCase()} converted to CNY at 1{" "}
                  {cart.currency_code?.toUpperCase()} = ¥{exchangeRate.toFixed(2)} CNY (zero extra
                  surcharge).
                </p>
              )}
              <p className="text-xs text-grey-60">
                {alipayMode === "alipay_production" || alipayMode === "alipay_sandbox"
                  ? "Clicking the button below redirects you directly to Alipay's encrypted cashier. After completing payment, you will return automatically to your confirmed order."
                  : "RSA2 gateway, async notify (/alipay/notify), and sync return verification are live. Configure ALIPAY_APP_ID, ALIPAY_PRIVATE_KEY, and ALIPAY_PUBLIC_KEY in server .env.prod to switch from simulator to Alipay cashier."}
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

          <PaymentButton cart={cart} data-testid="submit-order-button" />
        </div>
      )}
    </div>
  )
}

export default Review
