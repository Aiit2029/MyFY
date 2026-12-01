import { Metadata } from "next"
import { STORE_NAME } from "@lib/util/site"
import { PolicyPage, PolicySection } from "@modules/policies/templates"

export const dynamic = "force-dynamic"
export const revalidate = 60

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `How ${STORE_NAME} collects, uses, and protects your personal information.`,
}

export default function PrivacyPage() {
  return (
    <PolicyPage
      title="Privacy Policy"
      subtitle={`How ${STORE_NAME} (north.forlz.com) collects, uses, safeguards, and honors your rights over personal data.`}
      activeHref="/privacy"
    >
      <PolicySection title="1. Scope & Updates">
        <p>
          This Privacy Policy describes how <strong>{STORE_NAME}</strong> (&ldquo;Site&rdquo;,
          &ldquo;we&rdquo;, &ldquo;us&rdquo;, or &ldquo;our&rdquo;) collects, uses, and discloses
          personal information when you visit <code>north.forlz.com</code>, make a purchase, use our
          AI Lighting Concierge, or contact customer support (collectively, the
          &ldquo;Services&rdquo;). We may update this policy periodically to reflect operational,
          legal, or regulatory changes by posting the revised date on this page.
        </p>
      </PolicySection>

      <PolicySection title="2. Personal Information We Collect">
        <p>
          <strong>Information You Provide Directly:</strong>
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Contact details: name, email address, shipping/billing address, and telephone number.</li>
          <li>Order information: items ordered, finish/size selections, shipping preferences, and payment confirmation reference numbers.</li>
          <li>Account information: account email, hashed login credentials, and saved addresses.</li>
          <li>Customer support &amp; AI Concierge messages: questions about fixtures, dimensions, orders, or warranty claims (sensitive PII such as phone numbers and emails are automatically redacted in AI audit traces).</li>
        </ul>
        <p className="mt-2">
          <strong>Information Collected Automatically:</strong> Essential session cookies to preserve
          your shopping cart, selected region/currency, and sign-in session, plus basic server access
          telemetry (browser type, IP address, request timestamp) for security and abuse prevention.
        </p>
        <p className="mt-2">
          <strong>Payment Information:</strong> Payments are processed directly by our payment
          providers (such as Alipay Open Platform). {STORE_NAME} never collects or stores your
          Alipay password, PIN, or full bank card numbers.
        </p>
      </PolicySection>

      <PolicySection title="3. How We Use Your Personal Information">
        <ul className="list-disc pl-5 space-y-1.5">
          <li><strong>Order Fulfillment &amp; Shipping:</strong> Process orders, verify payment webhooks, arrange courier dispatch, send order/tracking emails, and administer returns or 2-year warranty claims.</li>
          <li><strong>Customer Care &amp; Product Guidance:</strong> Respond to email inquiries and power authenticated order-status lookup strictly scoped to your own account.</li>
          <li><strong>Security &amp; Fraud Prevention:</strong> Verify cryptographic payment signatures (RSA2), prevent prompt-injection or unauthorized account access, and enforce rate limits.</li>
          <li><strong>Legal Compliance:</strong> Maintain accounting, tax, and warranty records as required by applicable law.</li>
        </ul>
      </PolicySection>

      <PolicySection title="4. Disclosure & Third-Party Service Providers">
        <p>
          We do <strong>not</strong> sell or rent your personal data. We share minimum necessary
          details only with trusted operational partners:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Payment gateways (e.g. Alipay) to verify transactions and issue refunds.</li>
          <li>International logistics carriers (DPD, UPS, DHL, EMS) to deliver parcels and provide customs clearance.</li>
          <li>Cloud infrastructure and transactional email delivery providers operating under strict confidentiality obligations.</li>
        </ul>
      </PolicySection>

      <PolicySection title="5. Data Retention, Security & Your Rights">
        <p>
          We retain order and warranty records only for as long as necessary to fulfill purchases,
          honor our 2-year lighting warranty, and meet statutory accounting requirements. All traffic
          is encrypted in transit via HTTPS/TLS.
        </p>
        <p>
          Depending on your jurisdiction (including the EU/EEA GDPR, UK GDPR, and California CCPA),
          you may request access to, correction of, portability of, or deletion of your personal
          information by emailing{" "}
          <a href="mailto:support@forlz.com" className="underline text-shop-primary font-medium">
            support@forlz.com
          </a>
          . We verify identity before fulfilling data rights requests.
        </p>
      </PolicySection>
    </PolicyPage>
  )
}
