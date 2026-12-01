import type { Metadata } from "next"
import { isCheckoutPaused } from "@lib/checkout/availability"
import { checkoutText } from "@lib/checkout/copy"
import { getShopLanguage } from "@lib/market/server"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { PolicyPage } from "@modules/policies/templates"

export const dynamic = "force-dynamic"

export async function generateMetadata(): Promise<Metadata> {
  const language = await getShopLanguage()
  return { title: checkoutText(language, "policy"), description: checkoutText(language, isCheckoutPaused() ? "paused" : "policyOpen") }
}

export default async function PaymentMethodPage() {
  const language = await getShopLanguage()
  const paused = isCheckoutPaused()
  return (
    <PolicyPage title={checkoutText(language, "policy")} activeHref="/payment-method">
      <div data-testid={paused ? "checkout-paused" : undefined}>
        <p>{checkoutText(language, paused ? "paused" : "policyOpen")}</p>
        {paused && <p className="mt-3">{checkoutText(language, "browse")}</p>}
        <LocalizedClientLink href="/contact" className="mt-4 inline-block text-shop-primary underline">{checkoutText(language, "support")}</LocalizedClientLink>
      </div>
    </PolicyPage>
  )
}
