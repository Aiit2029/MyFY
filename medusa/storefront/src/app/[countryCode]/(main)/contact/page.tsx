import { Metadata } from "next"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { STORE_NAME } from "@lib/util/site"
import { PolicyCallout, PolicyPage, PolicySection } from "@modules/policies/templates"

export const dynamic = "force-dynamic"
export const revalidate = 60

export const metadata: Metadata = {
  title: "Contact Us",
  description: `Get in touch with ${STORE_NAME} customer care for order support, lighting advice, and trade inquiries.`,
}

export default function ContactPage() {
  return (
    <PolicyPage
      title="Contact Us"
      eyebrow="We're Here to Help"
      subtitle="Have a question about an order, choosing the right pendant diameter, or a residential project? Our lighting specialists reply within 24 hours on business days."
      activeHref="/contact"
    >
      <div className="grid grid-cols-1 xsmall:grid-cols-2 gap-4">
        <div className="rounded-xl border border-grey-20 bg-grey-5 p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-shop-primary">
            Email Support
          </p>
          <a
            href="mailto:support@forlz.com"
            className="mt-1.5 block text-lg font-semibold text-grey-90 hover:underline"
          >
            support@forlz.com
          </a>
          <p className="mt-2 text-sm text-grey-60">
            Include your order number (if applicable) for fastest assistance with cancellations,
            shipping updates, or replacement parts.
          </p>
        </div>
        <div className="rounded-xl border border-grey-20 bg-grey-5 p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-shop-primary">
            Support Hours
          </p>
          <p className="mt-1.5 text-lg font-semibold text-grey-90">
            Mon – Fri · 9:00 AM – 6:00 PM (GMT+8)
          </p>
          <p className="mt-2 text-sm text-grey-60">
            Weekday replies within 24 hours; weekend &amp; holiday inquiries answered within 24–48
            hours.
          </p>
        </div>
      </div>

      <PolicySection title="Quick Self-Service">
        <ul className="list-disc pl-5 space-y-2 text-sm">
          <li>
            <strong>Need instant product or policy answers?</strong> Open the{" "}
            <strong>AI Lighting Concierge</strong> in the bottom-right corner anytime (24/7).
          </li>
          <li>
            <strong>24-Hour Order Edit or Cancellation:</strong> Email{" "}
            <a href="mailto:support@forlz.com" className="underline text-shop-primary">
              support@forlz.com
            </a>{" "}
            with subject <code>Order Edit #...</code> and your updated color, size, or address.
          </li>
          <li>
            <strong>Transit Damage or Warranty Claim:</strong> Attach clear photos of the carton and
            fixture within 7 days of receipt for complimentary replacement glass or parts.
          </li>
        </ul>
      </PolicySection>

      <PolicyCallout title="Helpful Policy Links">
        <div className="flex flex-wrap gap-4 mt-1">
          <LocalizedClientLink href="/shipping" className="underline text-shop-primary">
            Shipping Policy
          </LocalizedClientLink>
          <LocalizedClientLink href="/returns" className="underline text-shop-primary">
            Returns &amp; Refunds
          </LocalizedClientLink>
          <LocalizedClientLink href="/warranty" className="underline text-shop-primary">
            2-Year Warranty
          </LocalizedClientLink>
          <LocalizedClientLink href="/payment-method" className="underline text-shop-primary">
            Payment Methods
          </LocalizedClientLink>
          <LocalizedClientLink href="/faq" className="underline text-shop-primary">
            FAQs
          </LocalizedClientLink>
        </div>
      </PolicyCallout>
    </PolicyPage>
  )
}
