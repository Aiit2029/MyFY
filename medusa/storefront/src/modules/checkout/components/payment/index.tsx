"use client"
import { RadioGroup } from "@headlessui/react"
import { getPaymentInfo, isAlipay, isManual } from "@lib/constants"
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
import { useCallback, useEffect, useState } from "react"

const Payment = ({
  cart,
  availablePaymentMethods,
}: {
  cart: HttpTypes.StoreCart
  availablePaymentMethods: { id: string }[]
}) => {
  const activeSession = cart.payment_collection?.payment_sessions?.find(
    (paymentSession) => paymentSession.status === "pending"
  )

  const defaultProvider =
    activeSession?.provider_id ??
    availablePaymentMethods.find((m) => isAlipay(m.id))?.id ??
    availablePaymentMethods[0]?.id ??
    ""

  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState(defaultProvider)

  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const params = useParams()
  const countryCode = typeof params?.countryCode === "string" ? params.countryCode : "us"

  const isOpen = searchParams.get("step") === "payment"

  const setPaymentMethod = async (method: string) => {
    setError(null)
    setSelectedPaymentMethod(method)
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
    router.push(pathname + "?" + createQueryString("step", "payment"), {
      scroll: false,
    })
  }

  const handleSubmit = async () => {
    setIsLoading(true)
    setError(null)
    try {
      const checkActiveSession = activeSession?.provider_id === selectedPaymentMethod

      // Always refresh Alipay session so return_url, cart_id, and latest cart total match
      if (!checkActiveSession || isAlipay(selectedPaymentMethod)) {
        const origin = typeof window !== "undefined" ? window.location.origin : ""
        await initiatePaymentSession(cart, {
          provider_id: selectedPaymentMethod,
          data: isAlipay(selectedPaymentMethod)
            ? {
                cart_id: cart.id,
                country_code: countryCode,
                ...(origin ? { return_url: `${origin}/${countryCode}/checkout/alipay-return` } : {}),
              }
            : {},
        })
      }

      return router.push(pathname + "?" + createQueryString("step", "review"), {
        scroll: false,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    setError(null)
  }, [isOpen])

  // Sort Alipay first in the payment selection list
  const orderedMethods = [...(availablePaymentMethods ?? [])].sort((a, b) => {
    const aAli = isAlipay(a.id) ? 0 : 1
    const bAli = isAlipay(b.id) ? 0 : 1
    return aAli - bAli
  })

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
          Payment
          {!isOpen && paymentReady && <CheckCircleSolid />}
        </Heading>
        {!isOpen && paymentReady && (
          <Text>
            <button
              onClick={handleEdit}
              className="text-ui-fg-interactive hover:text-ui-fg-interactive-hover"
              data-testid="edit-payment-button"
            >
              Edit
            </button>
          </Text>
        )}
      </div>
      <div>
        <div className={isOpen ? "block" : "hidden"}>
          {!paidByGiftcard && orderedMethods.length > 0 && (
            <RadioGroup
              value={selectedPaymentMethod}
              onChange={(value: string) => setPaymentMethod(value)}
            >
              {orderedMethods.map((paymentMethod) => (
                <div key={paymentMethod.id}>
                  <PaymentContainer
                    paymentProviderId={paymentMethod.id}
                    selectedPaymentOptionId={selectedPaymentMethod}
                  >
                    {isAlipay(paymentMethod.id) && (
                      <p className="text-xs text-grey-60 pl-8">
                        Instant RSA2-verified Alipay PC QR &amp; Mobile H5 checkout. USD/EUR totals
                        are transparently shown in CNY before payment.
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
                Payment method
              </Text>
              <Text
                className="txt-medium text-ui-fg-subtle"
                data-testid="payment-method-summary"
              >
                Gift card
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
            Continue to review
          </Button>
          {!selectedPaymentMethod && !paidByGiftcard && (
            <p id="payment-method-help" className="mt-2 text-sm text-grey-60">
              No payment method is available. Please try again later or contact support.
            </p>
          )}
        </div>

        <div className={isOpen ? "hidden" : "block"}>
          {cart && paymentReady && activeSession ? (
            <div className="flex items-start gap-x-4 w-full">
              <div className="flex flex-col w-1/3">
                <Text className="txt-medium-plus text-ui-fg-base mb-1">
                  Payment method
                </Text>
                <Text
                  className="txt-medium text-ui-fg-subtle"
                  data-testid="payment-method-summary"
                >
                  {getPaymentInfo(activeSession?.provider_id)?.title ||
                    activeSession?.provider_id}
                </Text>
              </div>
              <div className="flex flex-col flex-1">
                <Text className="txt-medium-plus text-ui-fg-base mb-1">
                  Payment details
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
                    {isAlipay(activeSession?.provider_id)
                      ? typeof activeSession.data?.cny_amount === "string"
                        ? `Alipay Checkout · ¥${activeSession.data.cny_amount} CNY`
                        : "Alipay RSA2 Instant Checkout"
                      : isManual(activeSession?.provider_id)
                        ? "Manual / Trade Invoice Order"
                        : "Proceed at review step"}
                  </Text>
                </div>
              </div>
            </div>
          ) : paidByGiftcard ? (
            <div className="flex flex-col w-1/3">
              <Text className="txt-medium-plus text-ui-fg-base mb-1">
                Payment method
              </Text>
              <Text
                className="txt-medium text-ui-fg-subtle"
                data-testid="payment-method-summary"
              >
                Gift card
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
