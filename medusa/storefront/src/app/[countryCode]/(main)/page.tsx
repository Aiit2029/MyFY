import Image from "next/image"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { getTheme } from "@themes"
import { getRegion } from "@lib/data/regions"
import { listProducts } from "@lib/data/products"
import ProductPreview from "@modules/products/components/product-preview"
import { notFound } from "next/navigation"
import Hero from "@modules/home/components/hero"

export const dynamic = "force-dynamic"

const FLAGSHIP_HANDLE =
  "danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room"

export default async function Home({
  params,
}: {
  params: Promise<{ countryCode: string }>
}) {
  const theme = getTheme()
  const { countryCode } = await params
  const region = await getRegion(countryCode)
  if (!region) notFound()
  const sym = region.currency_code?.toLowerCase() === "eur" ? "€" : "$"

  const trustPillars = [
    {
      title: "Free Insured Shipping",
      desc: `Complimentary delivery on orders over ${sym}50`,
      href: "/shipping",
    },
    {
      title: "30-Day Returns & 24h Edits",
      desc: "Free cancellation within 24 hours · mail-in returns",
      href: "/returns",
    },
    {
      title: "2-Year Lighting Warranty",
      desc: "Direct component coverage from verified delivery",
      href: "/warranty",
    },
    {
      title: "Alipay & Secure Checkout",
      desc: "Official RSA2 verified gateway with zero surcharges",
      href: "/payment-method",
    },
  ]

  const {
    response: { products },
  } = await listProducts({
    countryCode,
    queryParams: { limit: 12, order: "-created_at" },
  })

  const flagship =
    products.find((p) => p.handle === FLAGSHIP_HANDLE) ?? products[0]
  const isNorth = theme.id === "forlz-north"

  const categoryCards = [
    {
      label: "Pendant Lights",
      sub: "Sculptural dining & island silhouettes",
      image:
        products.find((p) => p.handle.includes("feranox"))?.thumbnail ||
        flagship?.thumbnail ||
        "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Classic_White.jpg",
      href: "/search?q=pendant",
    },
    {
      label: "Ceiling Flush Mounts",
      sub: "Low-profile travertine & architectural discs",
      image:
        products.find((p) => p.handle.includes("torvella"))?.thumbnail ||
        products.find((p) => p.handle.includes("fluxo"))?.thumbnail ||
        flagship?.thumbnail ||
        "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/1790143994548.jpg",
      href: "/search?q=ceiling",
    },
    {
      label: "Wall & Bedside Lights",
      sub: "Articulated reading arms & ambient glass",
      image:
        products.find((p) => p.handle.includes("swivel-arm"))?.thumbnail ||
        products.find((p) => p.handle.includes("orra"))?.thumbnail ||
        flagship?.thumbnail ||
        "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/1790144470004.jpg",
      href: "/search?q=wall",
    },
    {
      label: "Table & Objects",
      sub: "Color glass lamps & iron home sculptures",
      image:
        products.find((p) => p.handle.includes("orra"))?.thumbnail ||
        products.find((p) => p.handle.includes("lazy-dog"))?.thumbnail ||
        flagship?.thumbnail ||
        "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Hues_of_blue.jpg",
      href: "/search?q=table",
    },
  ]

  return (
    <div className="bg-shop-bg text-shop-fg">
      <Hero />

      {/* Service & Policy Trust Ribbon */}
      <section className="bg-white border-b border-shop-border">
        <div className="content-container py-6 grid grid-cols-1 xsmall:grid-cols-2 small:grid-cols-4 gap-5">
          {trustPillars.map((item) => (
            <LocalizedClientLink
              key={item.title}
              href={item.href}
              className="group flex flex-col gap-1 rounded-xl p-3 -m-1 hover:bg-shop-bg transition-colors"
            >
              <span className="text-sm font-semibold text-grey-90 group-hover:text-shop-primary">
                {item.title}
              </span>
              <span className="text-xs text-grey-60 leading-5">{item.desc}</span>
            </LocalizedClientLink>
          ))}
        </div>
      </section>

      {/* Flagship Product Spotlight for Forlz North */}
      {isNorth && flagship && (
        <section className="content-container py-14 small:py-20">
          <div className="rounded-3xl border border-shop-border bg-white overflow-hidden grid grid-cols-1 small:grid-cols-2 shadow-sm">
            <div className="relative min-h-[340px] small:min-h-[480px] bg-[#f3f2ee]">
              <Image
                src={
                  flagship.thumbnail ||
                  "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Hues_of_blue.jpg"
                }
                alt={flagship.title}
                fill
                sizes="(max-width: 1024px) 100vw, 50vw"
                className="object-cover"
              />
              <span className="absolute top-5 left-5 rounded-full bg-white/95 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-shop-primary shadow-sm">
                Flagship Edition · Layora
              </span>
            </div>

            <div className="p-8 small:p-14 flex flex-col justify-center gap-5">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary">
                Featured Architectural Fixture
              </p>
              <h2 className="font-shop-heading text-3xl small:text-4xl font-normal leading-tight text-grey-90">
                {flagship.title}
              </h2>
              <p className="text-sm small:text-base text-grey-60 leading-relaxed">
                Sculpted in stacked concentric aluminum tiers that shield the bulb from every angle.
                Available in two versatile diameters (30 cm &amp; 50 cm) and 20 Scandinavian finishes—from
                Classic White and Hues of Blue to brushed Brass and Copper.
              </p>

              <dl className="grid grid-cols-2 gap-4 py-4 border-y border-grey-10 text-xs">
                <div>
                  <dt className="text-grey-50 uppercase tracking-wider">Diameters</dt>
                  <dd className="text-grey-90 font-semibold mt-1">30 cm &amp; 50 cm</dd>
                </div>
                <div>
                  <dt className="text-grey-50 uppercase tracking-wider">Finishes</dt>
                  <dd className="text-grey-90 font-semibold mt-1">20 Nordic Colours</dd>
                </div>
                <div>
                  <dt className="text-grey-50 uppercase tracking-wider">Light Source</dt>
                  <dd className="text-grey-90 font-semibold mt-1">E27 · Max 40W · 110–240V</dd>
                </div>
                <div>
                  <dt className="text-grey-50 uppercase tracking-wider">Protection</dt>
                  <dd className="text-grey-90 font-semibold mt-1">Free Shipping · 2-Yr Warranty</dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-3 pt-1">
                <LocalizedClientLink
                  href={`/products/${flagship.handle}`}
                  className="inline-flex items-center justify-center rounded-full bg-shop-primary text-shop-primary-fg px-7 py-3.5 text-sm font-medium hover:opacity-90 transition"
                >
                  Inspect Full Details &amp; Finishes →
                </LocalizedClientLink>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Curated Categories */}
      {isNorth && products.length >= 4 && (
        <section className="content-container pb-14">
          <div className="flex items-end justify-between gap-4 mb-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary mb-2">
                Curated by Form
              </p>
              <h2 className="font-shop-heading text-2xl small:text-3xl font-normal text-grey-90">
                Shop by Lighting Category
              </h2>
            </div>
            <LocalizedClientLink
              href="/store"
              className="text-sm font-medium text-shop-primary hover:underline underline-offset-4"
            >
              Browse All →
            </LocalizedClientLink>
          </div>
          <div className="grid grid-cols-1 xsmall:grid-cols-2 small:grid-cols-4 gap-5">
            {categoryCards.map((cat) => (
              <LocalizedClientLink
                key={cat.label}
                href={cat.href}
                className="group relative aspect-[4/5] rounded-2xl overflow-hidden bg-shop-muted border border-shop-border"
              >
                <Image
                  src={cat.image}
                  alt={cat.label}
                  fill
                  sizes="(max-width: 768px) 100vw, 25vw"
                  className="object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-5 text-white">
                  <p className="font-shop-heading text-xl">{cat.label}</p>
                  <p className="text-xs text-white/80 mt-1">{cat.sub}</p>
                </div>
              </LocalizedClientLink>
            ))}
          </div>
        </section>
      )}

      {/* Full Signature Product Collection */}
      <section className="content-container py-12 small:py-16">
        <div className="flex flex-col small:flex-row small:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary mb-2">
              {products.length} Architectural Fixtures
            </p>
            <h2 className="font-shop-heading text-3xl small:text-4xl font-normal text-grey-90">
              {theme.home?.featuredTitle ?? "Featured Lighting"}
            </h2>
            <p className="mt-2 text-sm small:text-base text-grey-60 max-w-2xl">
              {theme.home?.featuredSubtitle ?? theme.hero.subtitle}
            </p>
          </div>
          <LocalizedClientLink
            href="/store"
            className="inline-flex items-center justify-center rounded-full border border-shop-primary text-shop-primary px-6 py-2.5 text-sm font-medium hover:bg-shop-primary hover:text-white transition w-fit"
          >
            View All Lighting →
          </LocalizedClientLink>
        </div>

        <div className="grid grid-cols-2 small:grid-cols-3 medium:grid-cols-4 gap-4 small:gap-6">
          {products.map((product) => (
            <ProductPreview key={product.id} product={product} region={region} />
          ))}
        </div>
      </section>

      {/* Editorial Brand Story & Support Banner */}
      {isNorth && (
        <section className="bg-white border-t border-shop-border">
          <div className="content-container py-16 grid grid-cols-1 small:grid-cols-[1.2fr_1fr] gap-10 items-center">
            <div className="flex flex-col gap-4">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary">
                The Forlz North Philosophy
              </p>
              <h2 className="font-shop-heading text-3xl text-grey-90 font-normal">
                Calm materials, honest pricing, and AI-guided lighting care.
              </h2>
              <p className="text-sm small:text-base text-grey-60 leading-relaxed max-w-xl">
                Not sure whether 30 cm or 50 cm suits your dining table, or need EU express
                timelines before scheduling your electrician? Open our 24/7 AI Lighting Concierge
                or explore our complete shipping, returns, and 2-year warranty policies.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <LocalizedClientLink
                  href="/about"
                  className="rounded-full bg-shop-primary text-white px-6 py-3 text-sm font-medium hover:opacity-90 transition"
                >
                  Read Our Story
                </LocalizedClientLink>
                <LocalizedClientLink
                  href="/faq"
                  className="rounded-full border border-grey-30 text-grey-90 px-6 py-3 text-sm font-medium hover:border-grey-90 transition"
                >
                  Lighting FAQs
                </LocalizedClientLink>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-2xl bg-shop-bg border border-shop-border p-5">
                <p className="font-shop-heading text-2xl text-grey-90">24 Hours</p>
                <p className="text-xs text-grey-60 mt-1 leading-5">
                  Free cancellation &amp; finish/size modifications after checkout.
                </p>
              </div>
              <div className="rounded-2xl bg-shop-bg border border-shop-border p-5">
                <p className="font-shop-heading text-2xl text-grey-90">30 Days</p>
                <p className="text-xs text-grey-60 mt-1 leading-5">
                  Mail-in return window on unused fixtures in original box.
                </p>
              </div>
              <div className="rounded-2xl bg-shop-bg border border-shop-border p-5">
                <p className="font-shop-heading text-2xl text-grey-90">2 Years</p>
                <p className="text-xs text-grey-60 mt-1 leading-5">
                  Structural &amp; hardware warranty from verified delivery date.
                </p>
              </div>
              <div className="rounded-2xl bg-shop-bg border border-shop-border p-5">
                <p className="font-shop-heading text-2xl text-grey-90">Alipay</p>
                <p className="text-xs text-grey-60 mt-1 leading-5">
                  RSA2 verified instant checkout with transparent CNY conversion.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
