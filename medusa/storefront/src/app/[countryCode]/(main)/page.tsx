import { notFound } from "next/navigation"
import { getRegion } from "@lib/data/regions"
import { listProducts } from "@lib/data/products"
import { getShopLanguage } from "@lib/market/server"
import { isCheckoutPaused } from "@lib/checkout/availability"
import { checkoutText } from "@lib/checkout/copy"
import { getTheme } from "@themes"
import { isDesign, studioSite } from "@modules/site-studio/design"
import { getPublishedDesign, getStudioCatalog } from "@modules/site-studio/server"
import defaults from "@modules/site-studio/defaults.json"
import StudioHome from "@modules/site-studio/home"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import Hero from "@modules/home/components/hero"
import NorthEdition from "@modules/home/components/north-edition"
import ProductPreview from "@modules/products/components/product-preview"

export const dynamic = "force-dynamic"

export default async function Home({ params }: { params: Promise<{ countryCode: string }> }) {
  const theme = getTheme()
  const site = studioSite(theme.id)
  const { countryCode } = await params
  const [region, language, published] = await Promise.all([
    getRegion(countryCode), site ? getShopLanguage(countryCode) : "en" as const, site ? getPublishedDesign(site) : null,
  ])
  if (!region) notFound()

  if (site) {
    const fallback = defaults[site]
    const design = published ?? (language !== "en" && isDesign(fallback, site) ? fallback : null)
    if (design) return <StudioHome site={site} countryCode={countryCode} locale={language} design={design} catalog={await getStudioCatalog(site, region, countryCode, language)} />
  }

  const result = await listProducts({ countryCode, queryParams: { limit: 12, order: "-created_at" } }).catch(() => null)
  const products = result?.response.products ?? []
  if (theme.id === "forlz-north") return <NorthEdition products={products} region={region} />

  const craft = site === "craft"
  const displayProducts = craft ? products.map(product => ({ ...product, variants: (product.variants ?? []).filter(variant => {
    const price = variant.calculated_price
    return price?.currency_code?.toLowerCase() === region.currency_code?.toLowerCase() && typeof price?.calculated_amount === "number" && Number.isFinite(price.calculated_amount) && price.calculated_amount >= 0
  }) })) : products
  const trustPillars = [
    { title: "Shipping & Delivery", desc: "Check delivery options for your destination", href: "/shipping" },
    { title: "30-Day Returns & 24h Edits", desc: "Free cancellation within 24 hours · mail-in returns", href: "/returns" },
    { title: "2-Year Lighting Warranty", desc: "Direct component coverage from verified delivery", href: "/warranty" },
    { title: checkoutText(language, "policy"), desc: checkoutText(language, isCheckoutPaused() ? "paused" : "policyOpen"), href: "/payment-method" },
  ]

  return (
    <div className="bg-shop-bg text-shop-fg">
      <Hero />
      <section className="bg-white border-b border-shop-border">
        <div className="content-container py-6 grid grid-cols-1 xsmall:grid-cols-2 small:grid-cols-4 gap-5">
          {trustPillars.map(item => (
            <LocalizedClientLink key={item.title} href={item.href} className="group flex flex-col gap-1 rounded-xl p-3 -m-1 hover:bg-shop-bg transition-colors">
              <span className="text-sm font-semibold text-grey-90 group-hover:text-shop-primary">{item.title}</span>
              <span className="text-xs text-grey-60 leading-5">{item.desc}</span>
            </LocalizedClientLink>
          ))}
        </div>
      </section>
      <section className="content-container py-12 small:py-16">
        <div className="flex flex-col small:flex-row small:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary mb-2">{products.length} Architectural Fixtures</p>
            <h2 className="font-shop-heading text-3xl small:text-4xl font-normal text-grey-90">{theme.home?.featuredTitle ?? "Featured Lighting"}</h2>
            <p className="mt-2 text-sm small:text-base text-grey-60 max-w-2xl">{theme.home?.featuredSubtitle ?? theme.hero.subtitle}</p>
          </div>
          <LocalizedClientLink href="/store" className="inline-flex items-center justify-center rounded-full border border-shop-primary text-shop-primary px-6 py-2.5 text-sm font-medium hover:bg-shop-primary hover:text-white transition w-fit">View All Lighting →</LocalizedClientLink>
        </div>
        <div className="grid grid-cols-2 small:grid-cols-3 medium:grid-cols-4 gap-4 small:gap-6">
          {displayProducts.map(product => <ProductPreview key={product.id} product={product} region={region} />)}
        </div>
        {!result && <p>We couldn’t load the collection right now.</p>}
      </section>
    </div>
  )
}
