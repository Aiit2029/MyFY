import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { convertToLocale } from "@lib/util/money"
import { formatDayRange, StorePolicies } from "@lib/util/store-policies"
import { getShopLanguage } from "@lib/market/server"
import { label } from "@lib/market/labels"
import { getTheme } from "@themes"

export const formatShippingRate = (rate: number, currencyCode: string) =>
  rate === 0 ? "Free" : convertToLocale({ amount: rate, currency_code: currencyCode })

const POLICY_LINKS = [
  { label: "Shipping Policy", href: "/shipping" },
  { label: "Returns & Refunds", href: "/returns" },
  { label: "2-Year Warranty", href: "/warranty" },
  { label: "Payment Methods", href: "/payment-method" },
  { label: "FAQs", href: "/faq" },
  { label: "Privacy Policy", href: "/privacy" },
  { label: "Terms of Service", href: "/terms" },
  { label: "Contact Us", href: "/contact" },
]

export const PolicyPage = async ({
  title,
  eyebrow = "Customer Care & Policies",
  subtitle,
  updatedAt = "Updated November 2026",
  activeHref,
  children,
}: {
  title: string
  eyebrow?: string
  subtitle?: string
  updatedAt?: string
  activeHref?: string
  children: React.ReactNode
}) => {
  const language = await getShopLanguage()
  const theme = getTheme()
  const isCraft = theme.id === "forlz-craft"
  const name = POLICY_LINKS.find(item => item.href === activeHref)?.label ?? title
  const unavailable = { en: "A separate Forlz Craft policy has not been published for this page. North’s policy does not apply to this shop.", zh: "Forlz Craft 暂未在此页发布本站说明；请勿将 North 的政策视为本站承诺。", de: "Für diese Seite hat Forlz Craft noch keine eigene Information veröffentlicht. Die Richtlinie von North gilt nicht für diesen Shop." }
  return (
  <div className="bg-shop-bg min-h-[70vh] py-12 small:py-16" data-testid="policy-page">
    <div className="content-container max-w-5xl">
      <div className="mb-10 pb-8 border-b border-shop-border">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary mb-3">
          {label(language,isCraft || language !== "en" ? "Customer Care & Policies" : eyebrow)}
        </p>
        <h1 className="font-shop-heading text-3xl small:text-4xl font-normal text-shop-fg tracking-tight mb-3">
          {label(language,isCraft && activeHref === "/warranty" ? "Warranty" : name)}
        </h1>
        {!isCraft && subtitle && language === "en" && (
          <p className="text-base text-grey-60 max-w-2xl leading-relaxed">{subtitle}</p>
        )}
        <p className="text-xs text-grey-50 mt-4">{!isCraft && language === "en" && `${updatedAt} · `}{theme.storeName}</p>
      </div>

      <div className="grid grid-cols-1 small:grid-cols-[220px_minmax(0,1fr)] gap-10 items-start">
        <aside className="small:sticky small:top-24">
          <nav aria-label="Policy navigation" className="flex flex-wrap small:flex-col gap-1.5">
            {POLICY_LINKS.map((item) => {
              const active = activeHref === item.href
              return (
                <LocalizedClientLink
                  key={item.href}
                  href={item.href}
                  className={`px-3.5 py-2 rounded-lg text-sm transition-colors ${
                    active
                      ? "bg-shop-primary text-shop-primary-fg font-medium"
                      : "text-grey-70 hover:bg-shop-muted hover:text-shop-fg"
                  }`}
                >
                  {label(language,isCraft && item.href === "/warranty" ? "Warranty" : item.label)}
                </LocalizedClientLink>
              )
            })}
          </nav>
        </aside>

        <article className="bg-white rounded-2xl border border-shop-border/80 p-6 small:p-10 shadow-sm flex flex-col gap-8 text-[15px] leading-7 text-grey-80">
          {activeHref === "/payment-method" ? children : isCraft ? <p>{unavailable[language]}</p> : <>{language !== "en" && <p>{label(language,"The full policy below is the English original.")}</p>}<div lang="en" className="flex flex-col gap-8">{children}</div></>}
        </article>
      </div>
    </div>
  </div>
  )
}

export const PolicySection = ({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) => (
  <section className="flex flex-col gap-3">
    <h2 className="font-shop-heading text-xl text-grey-90 font-normal border-b border-grey-10 pb-2">
      {title}
    </h2>
    <div className="flex flex-col gap-3 text-grey-70">{children}</div>
  </section>
)

export const PolicyCallout = ({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) => (
  <div className="rounded-xl border border-shop-border bg-shop-bg/70 p-4 text-sm text-grey-80">
    <p className="font-semibold text-shop-fg mb-1">{title}</p>
    <div className="text-grey-70 leading-6">{children}</div>
  </div>
)

export const PoliciesUnavailable = () => (
  <p className="text-ui-fg-subtle">
    Policy details for this region haven&apos;t been published yet.
  </p>
)

export const ShippingSummary = ({
  policies,
  currencyCode,
}: {
  policies: StorePolicies
  currencyCode: string
}) => (
  <dl className="grid grid-cols-1 xsmall:grid-cols-3 gap-4 rounded-xl border border-grey-20 bg-grey-5 p-5">
    <div>
      <dt className="text-xs uppercase tracking-wider text-grey-50">Standard Shipping ($50+)</dt>
      <dd className="text-base font-semibold text-grey-90 mt-1">
        {formatShippingRate(policies.shippingRate, currencyCode)}
      </dd>
    </div>
    <div>
      <dt className="text-xs uppercase tracking-wider text-grey-50">Order Processing</dt>
      <dd className="text-base font-semibold text-grey-90 mt-1">
        {formatDayRange(policies.handlingDays)} business days
      </dd>
    </div>
    <div>
      <dt className="text-xs uppercase tracking-wider text-grey-50">Estimated Transit</dt>
      <dd className="text-base font-semibold text-grey-90 mt-1">
        {formatDayRange(policies.transitDays)} business days
      </dd>
    </div>
  </dl>
)

export const PlaceholderNotice = () => (
  <p className="text-ui-fg-subtle" data-testid="policy-placeholder">
    Store policy details.
  </p>
)
