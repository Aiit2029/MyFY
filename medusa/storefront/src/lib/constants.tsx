import { CreditCard } from "@medusajs/icons"
import Bancontact from "@modules/common/icons/bancontact"
import Ideal from "@modules/common/icons/ideal"
import PayPal from "@modules/common/icons/paypal"
import React from "react"

/* Map of payment provider_id to their title and icon. Add in any payment providers you want to use. */
export const paymentInfoMap: Record<
  string,
  { title: string; icon: React.JSX.Element }
> = {
  pp_paypal_paypal: {
    title: "PayPal",
    icon: <PayPal />,
  },
  pp_alipay_sandbox: {
    title: "支付宝沙箱 / Alipay Sandbox",
    icon: <CreditCard />,
  },
  "pp_alipay-sandbox_alipay-sandbox": {
    title: "支付宝沙箱 / Alipay Sandbox",
    icon: <CreditCard />,
  },
  pp_system_default: {
    title: "TEST / Manual Payment",
    icon: <CreditCard />,
  },
  // Add more payment providers here
}

export const isPaypal = (providerId?: string) => {
  return providerId?.startsWith("pp_paypal")
}
export const isAlipay = (providerId?: string) => {
  return providerId?.startsWith("pp_alipay")
}
export const isManual = (providerId?: string) => {
  return providerId?.startsWith("pp_system_default")
}
export const getPaymentInfo = (providerId?: string) => providerId ? paymentInfoMap[providerId] : undefined

// Add currencies that don't need to be divided by 100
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
