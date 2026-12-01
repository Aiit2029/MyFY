import { checkoutText } from "@lib/checkout/copy"
import type { ShopLanguage } from "@lib/market/preferences"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

export default function CheckoutPaused({ language, paymentReturn = false }: { language: ShopLanguage; paymentReturn?: boolean }) {
  return (
    <section className="content-container max-w-2xl py-16" data-testid="checkout-paused">
      <h1 className="font-shop-heading text-3xl text-shop-fg">{checkoutText(language, "paused")}</h1>
      <p className="mt-4 text-grey-70">{checkoutText(language, paymentReturn ? "alreadyPaid" : "browse")}</p>
      <div className="mt-6 flex flex-wrap gap-6 text-shop-primary underline underline-offset-4">
        <LocalizedClientLink href="/cart">{checkoutText(language, "cart")}</LocalizedClientLink>
        <LocalizedClientLink href="/contact">{checkoutText(language, "support")}</LocalizedClientLink>
      </div>
    </section>
  )
}
