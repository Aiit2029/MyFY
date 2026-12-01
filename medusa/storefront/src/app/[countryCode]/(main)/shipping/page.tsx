import { Metadata } from "next"
import { getStorePolicies } from "@lib/data/store-policies"
import {
  PolicyCallout,
  PolicyPage,
  PolicySection,
  ShippingSummary,
} from "@modules/policies/templates"

export const dynamic = "force-dynamic"
export const revalidate = 60

export const metadata: Metadata = {
  title: "Shipping Policy",
  description:
    "Shipping information for the selected store and market.",
}

export default async function ShippingPage(props: {
  params: Promise<{ countryCode: string }>
}) {
  const { countryCode } = await props.params
  const { current, currencyCode } = await getStorePolicies(countryCode)
  if (!["usd", "eur"].includes(currencyCode.toLowerCase())) {
    return <PolicyPage title="Shipping Policy" activeHref="/shipping"><p>Shipping options and charges depend on the delivery address. Check the available methods at checkout. If none are available, this order cannot be shipped to that address.</p></PolicyPage>
  }
  const symbol = currencyCode?.toLowerCase() === "eur" ? "€" : "$"

  return (
    <PolicyPage
      title="Shipping Policy"
      subtitle="Insured architectural lighting delivery from our studio warehouses to homes and interior projects worldwide."
      activeHref="/shipping"
    >
      {current && (
        <ShippingSummary policies={current} currencyCode={currencyCode} />
      )}

      <PolicySection title="1. Delivery Areas">
        <ul className="list-disc pl-5 space-y-2">
          <li>
            Forlz North ships to the United States, Canada, United Kingdom, Germany,
            France, Netherlands, Belgium, Poland, Italy, Spain, Sweden, Austria,
            Singapore, and most major international destinations.
          </li>
          <li>
            <strong>Extended &amp; Remote Regions:</strong> Deliveries to Norway,
            Iceland, Cyprus, Alaska, Hawaii, and Puerto Rico carry a minimum express
            surcharge of <strong>{symbol}100 per fixture</strong>. Please email{" "}
            <a href="mailto:support@forlz.com" className="underline text-shop-primary">
              support@forlz.com
            </a>{" "}
            before ordering so our logistics desk can confirm routing.
          </li>
          <li>
            Need expedited air freight for a project deadline? International express
            upgrades are available on request via{" "}
            <a href="mailto:support@forlz.com" className="underline text-shop-primary">
              support@forlz.com
            </a>
            .
          </li>
          <li>
            Due to current carrier restrictions, we are temporarily unable to ship to
            Ukraine and sanctioned territories.
          </li>
        </ul>
      </PolicySection>

      <PolicySection title="2. Order Processing & Dispatch">
        <p className="font-medium text-grey-90">
          Total Delivery Time = Order Processing Time + Carrier Transit Time (in business days)
        </p>
        <p>Before every lighting fixture leaves our warehouse, our quality team completes a 5-point preparation check:</p>
        <ol className="list-decimal pl-5 space-y-1.5">
          <li>Verify live inventory and finish availability.</li>
          <li>Confirm any custom cord length, finish, or voltage specifications.</li>
          <li>Validate full delivery address (including street number, apartment/unit, and recipient phone).</li>
          <li>Perform glass/metal protective foam-crate inspection.</li>
          <li>Hand off to our insured courier and email your live tracking link.</li>
        </ol>
        <p className="text-sm text-grey-60">
          In-stock fixtures typically process in <strong>3–5 business days</strong>; made-to-order or
          multi-tier lighting pieces process in <strong>1–2 weeks</strong>.
        </p>
      </PolicySection>

      <PolicySection title="3. Shipping Rates & Methods">
        <div className="overflow-x-auto rounded-xl border border-grey-20">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="bg-grey-5 border-b border-grey-20 text-grey-90">
                <th className="py-3 px-4 font-semibold">Method / Tier</th>
                <th className="py-3 px-4 font-semibold">Carrier</th>
                <th className="py-3 px-4 font-semibold">Rate</th>
                <th className="py-3 px-4 font-semibold">Estimated Transit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-grey-10">
              <tr>
                <td className="py-3 px-4 font-medium text-grey-90">Free Standard Insured (Orders ≥ {symbol}50)</td>
                <td className="py-3 px-4">DPD / Regional Parcel / EMS</td>
                <td className="py-3 px-4 font-semibold text-emerald-700">Free</td>
                <td className="py-3 px-4">7–14 business days (large light parcels 2–4 weeks)</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-medium text-grey-90">Standard Insured (Orders under {symbol}50)</td>
                <td className="py-3 px-4">DPD / Regional Parcel</td>
                <td className="py-3 px-4">{symbol}20</td>
                <td className="py-3 px-4">7–14 business days</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-medium text-grey-90">US Priority Express</td>
                <td className="py-3 px-4">UPS / DHL Express</td>
                <td className="py-3 px-4">{symbol}20 – {symbol}200 (by volume)</td>
                <td className="py-3 px-4">3–7 business days</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-medium text-grey-90">EU Priority Express</td>
                <td className="py-3 px-4">UPS / DHL Express (Tariff-Free EU Hub)</td>
                <td className="py-3 px-4">{symbol}20 – {symbol}200 (by volume)</td>
                <td className="py-3 px-4">2–5 days (DE) · 3–7 days (FR/NL/BE/IT/ES/PL/SE/AT) · 6–10 days (other EU)</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-medium text-grey-90">Extended / Remote Regions</td>
                <td className="py-3 px-4">UPS / DHL Express</td>
                <td className="py-3 px-4">{symbol}100 per fixture</td>
                <td className="py-3 px-4">4–20 business days</td>
              </tr>
            </tbody>
          </table>
        </div>
      </PolicySection>

      <PolicySection title="4. Customs, Duties & Electrician Scheduling">
        <PolicyCallout title="Important Notice Before Booking an Electrician">
          Delivery windows are carrier estimates and may shift during customs inspections or peak
          seasons. Please <strong>never schedule an electrician&apos;s installation visit</strong>{" "}
          until your lighting package has physically arrived, been unboxed, and inspected in full.
        </PolicyCallout>
        <p>
          <strong>Customs &amp; Tariffs:</strong> Shipments fulfilled from our EU regional hub to EU
          destinations are tariff-free. For cross-border international deliveries outside your local
          customs zone, local import VAT or customs duties may be assessed by your destination
          country&apos;s customs authority and remain the responsibility of the recipient.
        </p>
        <p>
          <strong>Damaged or Missing Parcels:</strong> All shipments include transit protection. If
          your outer carton arrives crushed or a glass/metal component is damaged, photograph both the
          packaging and fixture within <strong>7 days of delivery</strong> and email{" "}
          <a href="mailto:support@forlz.com" className="underline text-shop-primary">
            support@forlz.com
          </a>{" "}
          for a free replacement part or fixture.
        </p>
      </PolicySection>
    </PolicyPage>
  )
}
