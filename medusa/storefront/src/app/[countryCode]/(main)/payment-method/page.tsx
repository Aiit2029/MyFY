import { Metadata } from "next"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { PolicyCallout, PolicyPage, PolicySection } from "@modules/policies/templates"

export const dynamic = "force-dynamic"
export const revalidate = 60

export const metadata: Metadata = {
  title: "Payment Methods & Security",
  description:
    "Pay securely on Forlz North using Alipay (PC & Mobile H5 with RSA2 verification), international checkout options, zero hidden surcharges, and full TLS encryption.",
}

export default function PaymentMethodPage() {
  return (
    <PolicyPage
      title="Payment Methods & Security"
      subtitle="Transparent, encrypted checkout with zero hidden payment surcharges."
      activeHref="/payment-method"
    >
      <PolicySection title="1. Accepted Payment Methods">
        <p>
          When you proceed to checkout on <strong>Forlz North</strong>, you are transferred to our
          verified payment gateway to complete your purchase securely:
        </p>
        <div className="grid grid-cols-1 xsmall:grid-cols-2 gap-4 my-2">
          <div className="rounded-xl border border-grey-20 p-5 bg-grey-5/60">
            <p className="font-semibold text-grey-90 mb-1">Alipay · 支付宝 (Instant Checkout)</p>
            <p className="text-sm text-grey-70">
              Official Alipay PC Web QR &amp; Mobile H5 gateway secured with RSA2 cryptographic
              signatures and real-time trade verification. USD and EUR cart totals are transparently
              displayed with their exact CNY settlement equivalent prior to payment.
            </p>
          </div>
          <div className="rounded-xl border border-grey-20 p-5 bg-grey-5/60">
            <p className="font-semibold text-grey-90 mb-1">International Checkout &amp; Trade Invoices</p>
            <p className="text-sm text-grey-70">
              Multi-currency USD &amp; EUR pricing with regional checkout support. For commercial or
              studio trade orders, contact{" "}
              <a href="mailto:support@forlz.com" className="underline text-shop-primary">
                support@forlz.com
              </a>{" "}
              for proforma invoicing.
            </p>
          </div>
        </div>
        <PolicyCallout title="No Additional Payment Surcharges">
          Forlz North never adds hidden payment processing fees beyond your displayed item price and
          selected shipping method.
        </PolicyCallout>
      </PolicySection>

      <PolicySection title="2. How Your Payment Information Is Protected">
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Zero Credential Storage:</strong> Forlz North never sees or stores your Alipay
            password, PIN, or full bank card number. We receive only cryptographic payment
            confirmation, trade reference number, and shipping/billing details required to fulfill
            your order.
          </li>
          <li>
            <strong>End-to-End HTTPS Encryption:</strong> Every storefront and API transaction on{" "}
            <code>north.forlz.com</code> and <code>api.forlz.com</code> is protected by TLS
            encryption—look for the padlock icon in your browser address bar.
          </li>
          <li>
            <strong>Human-Confirmed Checkout Only:</strong> Our AI Lighting Concierge can help you
            discover fixtures, compare specs, and prepare a cart link, but it can never execute or
            authorize a payment on your behalf.
          </li>
        </ul>
        <p className="text-sm text-grey-60">
          Learn more about how we protect your personal information in our{" "}
          <LocalizedClientLink href="/privacy" className="underline text-shop-primary font-medium">
            Privacy Policy →
          </LocalizedClientLink>
        </p>
      </PolicySection>

      <PolicySection title="3. Payment Support">
        <p>
          Have a question about currency conversion, Alipay settlement, or an invoice receipt?
          Contact our billing team at{" "}
          <a href="mailto:support@forlz.com" className="underline text-shop-primary font-medium">
            support@forlz.com
          </a>
          .
        </p>
      </PolicySection>
    </PolicyPage>
  )
}
