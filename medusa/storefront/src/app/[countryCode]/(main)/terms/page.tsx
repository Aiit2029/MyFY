import { Metadata } from "next"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { STORE_NAME } from "@lib/util/site"
import { PolicyPage, PolicySection } from "@modules/policies/templates"

export const dynamic = "force-dynamic"
export const revalidate = 60

export const metadata: Metadata = {
  title: "Terms of Service",
  description: `Terms and conditions governing purchases, lighting installation, pricing, and policies on ${STORE_NAME}.`,
}

export default function TermsPage() {
  return (
    <PolicyPage
      title="Terms of Service"
      subtitle={`Please read these Terms carefully before browsing or placing an order on ${STORE_NAME} (north.forlz.com).`}
      activeHref="/terms"
    >
      <PolicySection title="Overview">
        <p>
          This website is operated by <strong>{STORE_NAME}</strong> on our dedicated Medusa v2
          multi-brand commerce platform. Throughout the site, the terms &ldquo;we&rdquo;,
          &ldquo;us&rdquo;, and &ldquo;our&rdquo; refer to {STORE_NAME}. By visiting our site or
          purchasing a fixture from us, you agree to be bound by these Terms of Service and all
          referenced policies, including our{" "}
          <LocalizedClientLink href="/shipping" className="underline text-shop-primary">
            Shipping Policy
          </LocalizedClientLink>
          ,{" "}
          <LocalizedClientLink href="/returns" className="underline text-shop-primary">
            Returns &amp; Refunds Policy
          </LocalizedClientLink>
          ,{" "}
          <LocalizedClientLink href="/warranty" className="underline text-shop-primary">
            Warranty Policy
          </LocalizedClientLink>
          , and{" "}
          <LocalizedClientLink href="/privacy" className="underline text-shop-primary">
            Privacy Policy
          </LocalizedClientLink>
          .
        </p>
      </PolicySection>

      <PolicySection title="Section 1 – Online Store Eligibility & Lawful Use">
        <p>
          By agreeing to these Terms, you confirm that you are at least the age of majority in your
          state, province, or country of residence. You may not use our products or services for any
          illegal or unauthorized purpose, nor attempt to probe, bypass authentication, inject
          malicious scripts, or disrupt store availability.
        </p>
      </PolicySection>

      <PolicySection title="Section 2 – Products, Finishes & Electrical Safety">
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Color &amp; Hand-Finished Variation:</strong> We make every effort to photograph
            matte aluminum, opal glass, travertine, and brass finishes accurately. Subtle variations
            in tone or dimension (±1–2 cm) may occur due to screen calibration and handcraft
            processes.
          </li>
          <li>
            <strong>Voltage &amp; Bulbs:</strong> Unless explicitly stated otherwise on the product
            page, fixtures are rated for <strong>110V–240V worldwide use</strong> and light bulbs are
            sold separately so you may select your preferred local bulb base and Kelvin warmth.
          </li>
          <li>
            <strong>Licensed Installation:</strong> Hardwired ceiling, pendant, and wall fixtures
            must be installed by a qualified, licensed electrician in accordance with your local
            building and electrical codes. Never schedule installation prior to physical delivery and
            inspection.
          </li>
        </ul>
      </PolicySection>

      <PolicySection title="Section 3 – Pricing, Currencies & Orders">
        <p>
          Prices are displayed in USD or EUR depending on your selected store region and may change
          without prior notice before an order is confirmed. See our <LocalizedClientLink href="/payment-method" className="underline text-shop-primary">payment information</LocalizedClientLink> for current checkout availability.
        </p>
        <p>
          We reserve the right to refuse or cancel orders affected by pricing errors, suspected
          fraud, or stock exhaustion, with a full prompt refund to your original payment method. You
          may cancel or modify an order free of charge within <strong>24 hours</strong> of placement
          by contacting{" "}
          <a href="mailto:support@forlz.com" className="underline text-shop-primary">
            support@forlz.com
          </a>
          .
        </p>
      </PolicySection>

      <PolicySection title="Section 4 – Intellectual Property & AI Assistance">
        <p>
          All brand marks, product curation copy, custom photography layouts, and software interfaces
          on <code>north.forlz.com</code> belong to {STORE_NAME} or its licensors and may not be
          reproduced commercially without written permission. Our AI Lighting Concierge is provided
          to assist product discovery and policy guidance; in the event of any conflict, these
          published Terms and Policies govern.
        </p>
      </PolicySection>

      <PolicySection title="Section 5 – Limitation of Liability & Contact">
        <p>
          To the maximum extent permitted by law, {STORE_NAME} shall not be liable for indirect,
          incidental, or consequential damages (including electrician rescheduling fees caused by
          carrier transit delays). Our total liability for any claim relating to a purchase shall not
          exceed the amount actually paid for the applicable fixture.
        </p>
        <p>
          Questions about these Terms of Service should be sent to{" "}
          <a href="mailto:support@forlz.com" className="underline text-shop-primary font-medium">
            support@forlz.com
          </a>
          .
        </p>
      </PolicySection>
    </PolicyPage>
  )
}
