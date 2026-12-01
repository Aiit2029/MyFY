"use client"
import { RadioGroup } from "@headlessui/react"
import { getPaymentInfo, isAlipay, isManual } from "@lib/constants"
import { checkoutSelection, type PaymentMethods } from "@lib/checkout/payment"
import { checkoutText } from "@lib/checkout/copy"
import { useShopLanguage } from "@lib/market/context"
import { initiatePaymentSession } from "@lib/data/cart"
import { CheckCircleSolid, CreditCard } from "@medusajs/icons"
import ErrorMessage from "@modules/checkout/components/error-message"
import PaymentContainer from "@modules/checkout/components/payment-container"
import Divider from "@modules/common/components/divider"
import {
  Button,
  Container,
  Heading,
  Text,
  clx,
} from "@modules/common/components/ui"
import { HttpTypes } from "@medusajs/types"
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback, useState } from "react"

const Payment = ({
  cart,
  availablePaymentMethods,
}: {
  cart: HttpTypes.StoreCart
  availablePaymentMethods: PaymentMethods
}) => {
  const language = useShopLanguage()
  const countryCode = useParams<{ countryCode: string }>().countryCode
  const selection = checkoutSelection(cart, availablePaymentMethods, countryCode)
  const activeSession = selection?.session
  const savedProvider = activeSession?.provider_id ?? ""
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [choice, setChoice] = useState<string | null>(null)
  const selectedPaymentMethod = availablePaymentMethods.some(method => method.id === (choice ?? savedProvider)) ? choice ?? savedProvider : ""

  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()

  const isOpen = searchParams.get("step") === "payment"

  const setPaymentMethod = (method: string) => {
    setError(null)
    setChoice(method)
  }

  const paidByGiftcard = !!(
    (cart as unknown as Record<string, unknown>)?.gift_cards &&
    ((cart as unknown as Record<string, unknown>)?.gift_cards as unknown[])?.length > 0 &&
    cart?.total === 0
  )

  const paymentReady =
    (activeSession && (cart?.shipping_methods?.length ?? 0) !== 0) || paidByGiftcard

  const createQueryString = useCallback(
    (name: string, value: string) => {
      const nextParams = new URLSearchParams(searchParams)
      nextParams.set(name, value)
      return nextParams.toString()
    },
    [searchParams]
  )

  const handleEdit = () => {
    setError(null)
    setChoice(null)
    router.push(pathname + "?" + createQueryString("step", "payment"), {
      scroll: false,
    })
  }

  const handleSubmit = async () => {
    setIsLoading(true)
    setError(null)
    try {
      if (!paidByGiftcard && (!selectedPaymentMethod || !await initiatePaymentSession(selectedPaymentMethod, countryCode))) {
        setError(checkoutText(language, "failed"))
        router.refresh()
        return
      }

      return router.push(pathname + "?" + createQueryString("step", "review"), {
        scroll: false,
      })
    } catch {
      setError(checkoutText(language, "failed"))
    } finally {
      setIsLoading(false)
    }
  }

  const stale = !savedProvider && !!cart.payment_collection?.payment_sessions?.length

  return (
    <div className="bg-white">
      <div className="flex flex-row items-center justify-between mb-6">
        <Heading
          level="h2"
          className={clx(
            "flex flex-row text-3xl-regular gap-x-2 items-baseline",
            {
              "opacity-50 pointer-events-none select-none":
                !isOpen && !paymentReady,
            }
          )}
        >
          {checkoutText(language, "payment")}
          {!isOpen && paymentReady && <CheckCircleSolid />}
        </Heading>
        {!isOpen && paymentReady && (
          <Text>
            <button
              onClick={handleEdit}
              className="text-ui-fg-interactive hover:text-ui-fg-interactive-hover"
              data-testid="edit-payment-button"
            >
              {checkoutText(language, "edit")}
            </button>
          </Text>
        )}
      </div>
      <div>
        <div className={isOpen ? "block" : "hidden"}>
          {!paidByGiftcard && availablePaymentMethods.length > 0 && (
            <RadioGroup
              value={selectedPaymentMethod}
              onChange={(value: string) => setPaymentMethod(value)}
            >
              {availablePaymentMethods.map((paymentMethod) => (
                <div key={paymentMethod.id}>
                  <PaymentContainer
                    paymentProviderId={paymentMethod.id}
                    title={checkoutText(language, isManual(paymentMethod.id) ? "invoice" : "alipay")}
                    selectedPaymentOptionId={selectedPaymentMethod}
                  >
                    {isAlipay(paymentMethod.id) && (
                      <p className="text-xs text-grey-60 pl-8">
                        {checkoutText(language, "how")}
                      </p>
                    )}
                  </PaymentContainer>
                </div>
              ))}
            </RadioGroup>
          )}

          {paidByGiftcard && (
            <div className="flex flex-col w-1/3">
              <Text className="txt-medium-plus text-ui-fg-base mb-1">
                {checkoutText(language, "method")}
              </Text>
              <Text
                className="txt-medium text-ui-fg-subtle"
                data-testid="payment-method-summary"
              >
                {checkoutText(language, "gift")}
              </Text>
            </div>
          )}

          <ErrorMessage
            error={error}
            data-testid="payment-method-error-message"
          />

          <Button
            size="large"
            className="mt-6"
            onClick={handleSubmit}
            isLoading={isLoading}
            disabled={!selectedPaymentMethod && !paidByGiftcard}
            aria-describedby={!selectedPaymentMethod && !paidByGiftcard ? "payment-method-help" : undefined}
            data-testid="submit-payment-button"
          >
            {checkoutText(language, "next")}
          </Button>
          {!selectedPaymentMethod && !paidByGiftcard && (
            <p id="payment-method-help" className="mt-2 text-sm text-grey-60">
              {checkoutText(language, !availablePaymentMethods.length ? "none" : stale ? "changed" : "choose")}
            </p>
          )}
        </div>

        <div className={isOpen ? "hidden" : "block"}>
          {cart && paymentReady && activeSession ? (
            <div className="flex items-start gap-x-4 w-full">
              <div className="flex flex-col w-1/3">
                <Text className="txt-medium-plus text-ui-fg-base mb-1">
                  {checkoutText(language, "method")}
                </Text>
                <Text
                  className="txt-medium text-ui-fg-subtle"
                  data-testid="payment-method-summary"
                >
                  {checkoutText(language, isAlipay(activeSession.provider_id) ? "alipay" : "invoice")}
                </Text>
              </div>
              <div className="flex flex-col flex-1">
                <Text className="txt-medium-plus text-ui-fg-base mb-1">
                  {checkoutText(language, "details")}
                </Text>
                <div
                  className="flex gap-2 txt-medium text-ui-fg-subtle items-center"
                  data-testid="payment-details-summary"
                >
                  <Container className="flex items-center h-7 w-fit px-2 bg-ui-button-neutral-hover">
                    {getPaymentInfo(activeSession?.provider_id)?.icon || (
                      <CreditCard />
                    )}
                  </Container>
                  <Text>
                    {selection?.kind === "alipay" ? `${checkoutText(language, "due")}: ${selection.amount} CNY` : checkoutText(language, "invoice")}
                  </Text>
                </div>
              </div>
            </div>
          ) : paidByGiftcard ? (
            <div className="flex flex-col w-1/3">
              <Text className="txt-medium-plus text-ui-fg-base mb-1">
                {checkoutText(language, "method")}
              </Text>
              <Text
                className="txt-medium text-ui-fg-subtle"
                data-testid="payment-method-summary"
              >
                {checkoutText(language, "gift")}
              </Text>
            </div>
          ) : null}
        </div>
      </div>
      <Divider className="mt-8" />
    </div>
  )
}

export default Payment
