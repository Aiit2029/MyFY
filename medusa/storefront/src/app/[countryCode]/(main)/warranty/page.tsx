import { Metadata } from "next"
import { PolicyCallout, PolicyPage, PolicySection } from "@modules/policies/templates"

export const dynamic = "force-dynamic"
export const revalidate = 60

export const metadata: Metadata = {
  title: "2-Year Lighting Warranty",
  description:
    "Forlz North 2-year limited lighting warranty covering fixture structures, LED drivers, rechargeable lamps, and replacement parts.",
}

export default function WarrantyPage() {
  return (
    <PolicyPage
      title="2-Year Lighting Warranty"
      subtitle="Every Forlz North lighting fixture is backed by transparent component coverage from your verified date of delivery."
      activeHref="/warranty"
    >
      <PolicyCallout title="Coverage Begins on Your Delivery Date">
        All warranty periods are calculated from the official courier delivery timestamp shown on
        your tracking record.
      </PolicyCallout>

      <PolicySection title="1. Tiered Warranty Coverage">
        <div className="overflow-x-auto rounded-xl border border-grey-20">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="bg-grey-5 border-b border-grey-20 text-grey-90">
                <th className="py-3 px-4 font-semibold">Product / Component Category</th>
                <th className="py-3 px-4 font-semibold">Warranty Period</th>
                <th className="py-3 px-4 font-semibold">Resolution</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-grey-10">
              <tr>
                <td className="py-3 px-4 font-medium text-grey-90">
                  Non-LED Fixtures &amp; Metal / Glass Structural Hardware
                </td>
                <td className="py-3 px-4 font-semibold text-shop-primary">2 Years</td>
                <td className="py-3 px-4">Free replacement parts (buyer covers shipping)</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-medium text-grey-90">
                  Structural &amp; Mechanical Parts of Integrated LED Fixtures
                </td>
                <td className="py-3 px-4 font-semibold text-shop-primary">2 Years</td>
                <td className="py-3 px-4">Free replacement parts (buyer covers shipping)</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-medium text-grey-90">
                  Integrated LED Light Sources, Strips &amp; LED Drivers
                </td>
                <td className="py-3 px-4 font-semibold text-grey-90">6 Months</td>
                <td className="py-3 px-4">Free replacement accessories (buyer covers shipping)</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-medium text-grey-90">
                  Rechargeable Portable LED Table Lamps
                </td>
                <td className="py-3 px-4 font-semibold text-grey-90">3 Months</td>
                <td className="py-3 px-4">Free full lamp replacement (buyer covers shipping)</td>
              </tr>
            </tbody>
          </table>
        </div>
      </PolicySection>

      <PolicySection title="2. What Is Excluded">
        <ul className="list-disc pl-5 space-y-2">
          <li>Damage caused by accidents, drops, improper wiring, non-compliant dimmers, abuse, or neglect.</li>
          <li>Natural aging, patina development, or normal surface wear on brass, copper, aluminum, or stone finishes.</li>
          <li>Consumable E27/E14/G9 replaceable bulbs not supplied as part of an integrated LED module.</li>
          <li>Items purchased from unauthorized third-party resellers or online auction platforms.</li>
          <li>
            Man-made damage: replacement parts remain available for separate purchase at component
            cost plus shipping.
          </li>
        </ul>
      </PolicySection>

      <PolicySection title="3. How to Submit a Warranty Claim">
        <ol className="list-decimal pl-5 space-y-2">
          <li>
            Email{" "}
            <a href="mailto:support@forlz.com" className="underline text-shop-primary font-medium">
              support@forlz.com
            </a>{" "}
            with your Forlz North order number.
          </li>
          <li>
            Attach clear photos or a short video demonstrating the lighting defect or failed
            component.
          </li>
          <li>
            Our technical team responds within <strong>24 hours on business days</strong> (24–48
            hours on weekends) to arrange your replacement component or unit.
          </li>
        </ol>
      </PolicySection>
    </PolicyPage>
  )
}
