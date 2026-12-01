import { isCheckoutPaused } from "@lib/checkout/availability"
import { getShopLanguage } from "@lib/market/server"
import CheckoutPaused from "@modules/checkout/components/checkout-paused"

export default async function PaymentReturnLayout({ children }: { children: React.ReactNode }) {
  return isCheckoutPaused() ? <CheckoutPaused language={await getShopLanguage()} paymentReturn /> : children
}
