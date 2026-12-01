import { Metadata } from "next"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { isCheckoutPaused } from "@lib/checkout/availability"
import { checkoutText } from "@lib/checkout/copy"
import { getShopLanguage } from "@lib/market/server"
import { PolicyPage, PolicySection } from "@modules/policies/templates"

export const dynamic = "force-dynamic"
export const revalidate = 60

export const metadata: Metadata = {
  title: "FAQs – Frequently Asked Questions",
  description:
    "Answers about shipping fees, returns, cancellations, checkout, worldwide voltage, bulbs, and warranty.",
}

const FAQ_ITEMS = [
  {
    q: "A. What are the delivery fees?",
    a: "We offer Free Standard Insured Shipping on all orders over $50 USD (or €50 EUR). Orders under $50 / €50 carry a flat $20 / €20 standard shipping fee. Expedited UPS/DHL Priority Express is also available at checkout. Remote regions (Norway, Iceland, Cyprus, Hawaii, Alaska, Puerto Rico) carry a $100 / €100 express surcharge per fixture.",
  },
  {
    q: "B. Do you provide returns and exchanges?",
    a: "Yes. We gladly accept mail-in returns within 30 days of delivery. Returned lighting fixtures must be unused, uninstalled, in their original protective packaging, and complete with all hardware and manuals. Please include your order confirmation or RMA reference when returning an item.",
  },
  {
    q: "C. What payment options are supported?",
    a: null,
  },
  {
    q: "D. How do I cancel or modify my order?",
    a: "Within 24 hours of purchase, email support@forlz.com with your order number to cancel free of charge for a full refund, or to modify color, diameter, finish, or phone details. After 24 hours, orders enter fulfillment and cannot be altered—though we can still update your shipping address before courier handover.",
  },
  {
    q: "E. Are light bulbs included, and will fixtures work with my country's voltage?",
    a: "Our fixtures support 110V–240V worldwide voltage unless explicitly noted otherwise, making them compatible across North America, Europe, UK, and Asia. Standard E27/E14/G9 bulbs are not included unless stated so you can choose your preferred color temperature (we recommend 2700K–3000K warm white LED bulbs).",
  },
  {
    q: "F. How does the 2-year lighting warranty work?",
    a: "All Forlz North fixtures carry a 2-year warranty on metal/glass structures and non-LED parts from the delivery date (6 months on integrated LED drivers/light sources, 3 months on rechargeable portable table lamps). Simply email support@forlz.com with your order number and photos/video of any manufacturing issue.",
  },
  {
    q: "G. What is the return shipping method?",
    a: "Returns are completed By Mail to the return warehouse specified in your RMA approval email. Please ship approved returns within 7 days of authorization and share the tracking number with our support desk.",
  },
]

export default async function FaqPage() {
  const language = await getShopLanguage()
  return (
    <PolicyPage
      title="Frequently Asked Questions"
      subtitle="Questions about ordering architectural lighting, delivery timelines, checkout, and after-sales care."
      activeHref="/faq"
    >
      <div className="divide-y divide-grey-10">
        {FAQ_ITEMS.map((item) => (
          <details key={item.q} open className="group py-4 first:pt-0 last:pb-0">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-grey-90 text-base">
              <span>{item.q}</span>
              <span className="text-grey-40 transition-transform group-open:rotate-45 text-xl leading-none">
                +
              </span>
            </summary>
            <p lang={item.a ? undefined : language} className="mt-3 text-grey-70 text-[15px] leading-7 pr-6">{item.a ?? checkoutText(language, isCheckoutPaused() ? "paused" : "policyOpen")}</p>
          </details>
        ))}
      </div>

      <PolicySection title="Still Have a Question?">
        <p>
          Try our instant <strong>AI Lighting Concierge</strong> in the bottom-right corner for live
          fixture specs and policy answers, or email our lighting specialists at{" "}
          <a href="mailto:support@forlz.com" className="underline text-shop-primary font-medium">
            support@forlz.com
          </a>{" "}
          (Monday–Friday, 9:00 AM–6:00 PM GMT+8). You can also review our{" "}
          <LocalizedClientLink href="/shipping" className="underline text-shop-primary">
            Shipping Policy
          </LocalizedClientLink>{" "}
          and{" "}
          <LocalizedClientLink href="/returns" className="underline text-shop-primary">
            Returns Policy
          </LocalizedClientLink>
          .
        </p>
      </PolicySection>
    </PolicyPage>
  )
}
