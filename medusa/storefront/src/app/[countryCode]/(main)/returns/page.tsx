import { Metadata } from "next"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { PolicyCallout, PolicyPage, PolicySection } from "@modules/policies/templates"

export const dynamic = "force-dynamic"
export const revalidate = 60

export const metadata: Metadata = {
  title: "Returns, Refunds & Cancellations Policy",
  description:
    "Forlz North 24-hour free order cancellation, 30-day mail-in returns, damaged/incorrect item replacement, and transparent restocking schedule.",
}

export default function ReturnsPage() {
  return (
    <PolicyPage
      title="Returns, Refunds & Cancellations"
      subtitle="Clear, fair return guidelines tailored for fragile architectural lighting fixtures and made-to-order pieces."
      activeHref="/returns"
    >
      <PolicyCallout title="At a Glance">
        <strong>24-Hour Free Cancellation &amp; Edits</strong> ·{" "}
        <strong>30-Day Mail-In Return Window</strong> ·{" "}
        <strong>7-Day Transit Damage &amp; Error Protection</strong> ·{" "}
        <strong>2-Year Lighting Warranty</strong>
      </PolicyCallout>

      <PolicySection title="1. Order Cancellation & Modification (Within 24 Hours)">
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Free Cancellation:</strong> You may cancel your order free of charge within{" "}
            <strong>24 hours</strong> of placing it by emailing your order number to{" "}
            <a href="mailto:support@forlz.com" className="underline text-shop-primary">
              support@forlz.com
            </a>
            . We confirm and issue a full refund within 24 hours on business days.
          </li>
          <li>
            <strong>Free Modifications:</strong> Within 24 hours, you can update finish, color,
            diameter, shipping address, or phone number at no cost. Shipping address corrections
            remain possible anytime prior to carrier handover.
          </li>
          <li>
            <strong>After Dispatch / Refused Delivery:</strong> Once an order has shipped, it
            cannot be intercepted. If you insist on cancelling or refuse delivery without transit
            damage, a <strong>30%–50% warehouse handling &amp; storage fee</strong> plus outbound
            and return freight will be deducted from the refund.
          </li>
        </ul>
      </PolicySection>

      <PolicySection title="2. 30-Day Return Eligibility & Mail-In Process">
        <p>
          Please inspect your package within <strong>7 days of signing for delivery</strong> to
          confirm the fixture, finish, and components arrived intact.
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            You have <strong>30 days from the delivery date</strong> to request a return by mail.
          </li>
          <li>
            Returned lighting fixtures must be <strong>unused, uninstalled</strong>, in their
            original protective box, in resalable condition, and complete with all mounting
            hardware, canopies, and manuals.
          </li>
          <li>
            Once our team approves your Return Merchandise Authorization (RMA) and provides the
            designated return warehouse address, please ship the parcel within{" "}
            <strong>7 days</strong> and share the tracking number.
          </li>
          <li>
            Return shipping costs are paid by the customer (unless otherwise agreed for verified
            warranty/defect cases). Do not send items back to the sender label without RMA approval.
          </li>
        </ul>
      </PolicySection>

      <PolicySection title="3. Non-Returnable Items">
        <p>The standard 30-day return right does not apply to:</p>
        <ol className="list-decimal pl-5 space-y-1.5">
          <li>
            <strong>Customized &amp; Bespoke Fixtures</strong> manufactured to custom dimensions,
            special colors, or custom drop lengths requested by the customer.
          </li>
          <li>
            <strong>Standalone Accessories &amp; Consumables</strong>, including light bulbs,
            replacement cords, and custom hardware pulls.
          </li>
          <li>
            <strong>Large / Bulk Orders</strong> of <strong>3 or more identical fixtures</strong>{" "}
            (we recommend ordering 1 sample fixture first for commercial or multi-room projects).
          </li>
          <li>
            Fixtures that have been wired, mounted, modified, soiled, or returned without original
            protective packaging.
          </li>
        </ol>
      </PolicySection>

      <PolicySection title="4. Damaged, Defective, or Incorrect Items">
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Transit Damage (Glass / Shades):</strong> Report within{" "}
            <strong>7 days of receipt</strong> with clear photos/videos of both the carton and the
            affected component. We ship replacement glass shades or structural parts{" "}
            <strong>at no additional charge</strong>.
          </li>
          <li>
            <strong>Incorrect Item Received:</strong> Report within <strong>7 days</strong> of
            delivery. Once verified against your order record, we will dispatch the correct fixture
            promptly (typically within 1–4 weeks, and no later than 8 weeks for bespoke finishes).
          </li>
          <li>
            If you decline a free replacement and prefer a refund return on a replaceable part or
            error, standard return shipping and up to a 35% handling deduction may apply.
          </li>
        </ul>
      </PolicySection>

      <PolicySection title="5. Restocking Fee Schedule">
        <p>
          For voluntary returns (such as change of mind, finding a different fixture, or ordering
          the wrong size), restocking fees reflect inspection, repacking, and fragile-goods
          handling:
        </p>
        <div className="overflow-x-auto rounded-xl border border-grey-20">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="bg-grey-5 border-b border-grey-20 text-grey-90">
                <th className="py-3 px-4 font-semibold">Return Scenario</th>
                <th className="py-3 px-4 font-semibold">Restocking Fee</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-grey-10">
              <tr>
                <td className="py-3 px-4">Change of mind, unopened / original condition within 30 days</td>
                <td className="py-3 px-4 font-medium text-grey-90">20% of item price</td>
              </tr>
              <tr>
                <td className="py-3 px-4">Change of mind within 30 days, arrived damaged or incomplete</td>
                <td className="py-3 px-4 font-medium text-grey-90">Up to 50% of item price</td>
              </tr>
              <tr>
                <td className="py-3 px-4">Original condition returned after the 30-day window expired</td>
                <td className="py-3 px-4 font-medium text-grey-90">Up to 80% of item price</td>
              </tr>
              <tr>
                <td className="py-3 px-4">Damaged or non-conforming item returned after 30 days</td>
                <td className="py-3 px-4 font-medium text-grey-90">Up to 100% (non-refundable)</td>
              </tr>
            </tbody>
          </table>
        </div>
      </PolicySection>

      <PolicySection title="6. Refund Timeline & Warranty">
        <p>
          Once your authorized return arrives at our warehouse and passes inspection, approved
          refunds are returned to your original payment method (including Alipay or payment card)
          within <strong>5–7 business days</strong>. Please contact{" "}
          <a href="mailto:support@forlz.com" className="underline text-shop-primary">
            support@forlz.com
          </a>{" "}
          directly before initiating a third-party payment dispute so we can resolve your case
          faster.
        </p>
        <p>
          Looking for post-delivery defect protection? Read our full{" "}
          <LocalizedClientLink href="/warranty" className="underline text-shop-primary font-medium">
            2-Year Lighting Warranty Policy →
          </LocalizedClientLink>
        </p>
      </PolicySection>
    </PolicyPage>
  )
}
