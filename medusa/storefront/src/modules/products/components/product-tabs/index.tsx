"use client"

import Accordion from "./accordion"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { HttpTypes } from "@medusajs/types"

type ProductTabsProps = {
  product: HttpTypes.StoreProduct
}

const ProductTabs = ({ product }: ProductTabsProps) => {
  const tabs = [
    {
      label: "Specifications & Electrical",
      component: <ProductInfoTab product={product} />,
    },
    {
      label: "Shipping & Delivery",
      component: <ShippingInfoTab />,
    },
    {
      label: "Returns & 2-Year Warranty",
      component: <ReturnsWarrantyTab />,
    },
    {
      label: "Installation & Care",
      component: <CareTab />,
    },
  ]

  return (
    <div className="w-full pt-2">
      <Accordion type="multiple" defaultValue={["Specifications & Electrical"]}>
        {tabs.map((tab, i) => (
          <Accordion.Item
            key={i}
            title={tab.label}
            headingSize="medium"
            value={tab.label}
          >
            {tab.component}
          </Accordion.Item>
        ))}
      </Accordion>
    </div>
  )
}

const ProductInfoTab = ({ product }: ProductTabsProps) => {
  const isFlagship = product.handle.includes("danish-design-pendant-light")
  const desc = (product.description ?? "").toLowerCase()
  const isIntegratedLed =
    desc.includes("integrated led") ||
    desc.includes("built-in led") ||
    desc.includes("led strip")
  const finishOption = product.options?.find((o) => /finish/i.test(o.title ?? ""))
  const singleFinish =
    finishOption?.values?.length === 1 ? finishOption.values[0].value : null

  return (
    <div className="text-xs leading-6 py-4 text-grey-70">
      <div className="grid grid-cols-2 gap-x-6 gap-y-4">
        <div>
          <span className="font-semibold text-grey-90 block">Material &amp; Finish</span>
          <p>
            {product.material ||
              (isFlagship
                ? "Spun Aluminum / Metal"
                : singleFinish
                  ? singleFinish
                  : "Architectural Metal & Glass")}
          </p>
        </div>
        <div>
          <span className="font-semibold text-grey-90 block">Voltage</span>
          <p>110V – 240V Worldwide</p>
        </div>
        <div>
          <span className="font-semibold text-grey-90 block">Light Source</span>
          <p>
            {isFlagship
              ? "E27 Base · Max 40W (Bulb not included)"
              : isIntegratedLed
                ? "Integrated LED (Included · 6-Month LED Warranty)"
                : "Standard LED Compatible (See fixture specs below)"}
          </p>
        </div>
        <div>
          <span className="font-semibold text-grey-90 block">Dimensions / Weight</span>
          <p>
            {product.length && product.width && product.height
              ? `${product.length}L × ${product.width}W × ${product.height}H`
              : isFlagship
                ? "Ø 30 cm (11.8″) or Ø 50 cm (19.7″)"
                : product.weight
                  ? `${product.weight} g`
                  : "See size options above"}
          </p>
        </div>
      </div>
    </div>
  )
}

const ShippingInfoTab = () => (
  <div className="text-xs leading-6 py-4 text-grey-70 space-y-2">
    <p>
      <strong>Free Standard Insured Shipping</strong> on orders over $50 ($20 under $50). In-stock
      fixtures dispatch within <strong>3–5 business days</strong>; transit averages 7–14 business
      days (or 3–7 business days with UPS/DHL Priority Express).
    </p>
    <p className="text-grey-60">
      Please wait until your fixture physically arrives and passes inspection before scheduling an
      electrician.
    </p>
    <LocalizedClientLink
      href="/shipping"
      className="inline-block underline font-medium text-shop-primary pt-1"
    >
      Read Full Shipping Policy →
    </LocalizedClientLink>
  </div>
)

const ReturnsWarrantyTab = () => (
  <div className="text-xs leading-6 py-4 text-grey-70 space-y-2">
    <p>
      <strong>24-Hour Free Cancellation &amp; Edits:</strong> Modify finish, size, or cancel free
      within 24 hours via <code>support@forlz.com</code>.
    </p>
    <p>
      <strong>30-Day Mail-In Returns:</strong> Unused fixtures in original packaging may be
      returned within 30 days of delivery. Damaged glass/shades reported within 7 days are replaced
      free of charge.
    </p>
    <p>
      <strong>2-Year Lighting Warranty:</strong> Structural &amp; hardware components covered for 2
      years from delivery (6 months on integrated LED drivers/light sources).
    </p>
    <div className="flex gap-4 pt-1">
      <LocalizedClientLink href="/returns" className="underline font-medium text-shop-primary">
        Returns Policy →
      </LocalizedClientLink>
      <LocalizedClientLink href="/warranty" className="underline font-medium text-shop-primary">
        Warranty Policy →
      </LocalizedClientLink>
    </div>
  </div>
)

const CareTab = () => (
  <div className="text-xs leading-6 py-4 text-grey-70 space-y-2">
    <p>
      Hardwired ceiling and wall lighting should be installed by a qualified licensed electrician.
      Always disconnect power at the circuit breaker prior to installation or bulb replacement.
    </p>
    <p>
      Clean matte aluminum, brass, and opal glass shades with a dry, lint-free microfiber cloth.
      Avoid abrasive or ammonia-based cleaners.
    </p>
  </div>
)

export default ProductTabs
