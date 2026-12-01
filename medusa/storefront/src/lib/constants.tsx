import { CreditCard } from "@medusajs/icons"
import PayPal from "@modules/common/icons/paypal"
import React from "react"
import { ALIPAY_PROVIDER } from "@lib/checkout/payment"
export { isAlipay, isManual } from "@lib/checkout/payment"

const AlipayBadge = () => (
  <span className="inline-flex items-center justify-center rounded-md bg-[#1677ff] px-2 py-0.5 text-[11px] font-bold tracking-wide text-white">
    支 Alipay
  </span>
)

/* Map of payment provider_id to their title and icon. */
export const paymentInfoMap: Record<
  string,
  { title: string; icon: React.JSX.Element }
> = {
  pp_paypal_paypal: {
    title: "PayPal",
    icon: <PayPal />,
  },
  [ALIPAY_PROVIDER]: {
    title: "Alipay · 支付宝",
    icon: <AlipayBadge />,
  },
  pp_system_default: {
    title: "Manual / Trade Invoice Checkout",
    icon: (
      <span className="inline-flex items-center justify-center rounded-md border border-grey-30 bg-grey-5 px-2 py-0.5 text-[11px] font-medium text-grey-70">
        Invoice
      </span>
    ),
  },
}

export const isPaypal = (providerId?: string) => {
  return providerId?.startsWith("pp_paypal")
}
export const getPaymentInfo = (providerId?: string) =>
  providerId ? paymentInfoMap[providerId] : undefined

// Currencies that don't need to be divided by 100
export const noDivisionCurrencies = [
  "krw",
  "jpy",
  "vnd",
  "clp",
  "pyg",
  "xaf",
  "xof",
  "bif",
  "djf",
  "gnf",
  "kmf",
  "mga",
  "rwf",
  "xpf",
  "htg",
  "vuv",
  "xag",
  "xdr",
  "xau",
]
