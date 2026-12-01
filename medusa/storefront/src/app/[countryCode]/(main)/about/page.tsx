import { Metadata } from "next"
import Image from "next/image"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { getTheme } from "@themes"
import { getShopLanguage } from "@lib/market/server"
import { label } from "@lib/market/labels"

export const dynamic = "force-dynamic"
export const revalidate = 60

export const metadata: Metadata = {
  title: `About ${getTheme().storeName}`,
  description:
    "Modern architectural lighting shaped by proportion, tactile materials, and calm atmosphere for thoughtful homes.",
}

const PILLARS = [
  {
    num: "01",
    title: "Atmosphere",
    tagline: "Begin with a feeling.",
    copy: "A calm pool of light above the dining table. A softer layered glow as evening settles. We curate every pendant, flush mount, and wall sconce for how it transforms the room at every hour.",
  },
  {
    num: "02",
    title: "Material Honesty",
    tagline: "Look a little closer.",
    copy: "Mouth-blown milk glass, concentric spun aluminum, brushed brass, and sculptural iron. We prioritize honest surfaces that reward both daylight inspection and warm evening reflection.",
  },
  {
    num: "03",
    title: "Considered Proportion",
    tagline: "Built for real homes.",
    copy: "From intimate 30 cm kitchen islands to statement 50 cm dining canopies, each fixture is engineered for glare-free optics, universal 110V–240V compatibility, and enduring daily life.",
  },
]

const MATERIALS = [
  {
    code: "01",
    name: "Opal & Smoked Glass",
    detail: "Diffuses harsh filaments into a quiet, cloud-like halo that adds depth to dining and bedside corners.",
  },
  {
    code: "02",
    name: "Spun Aluminum & Brass",
    detail: "Precision-formed multi-tier shades direct warm light downward while keeping sightlines completely glare-free.",
  },
  {
    code: "03",
    name: "Travertine & Natural Stone",
    detail: "Tactile mineral grain brings grounded warmth to flush-mount ceiling lights and architectural bedrooms.",
  },
  {
    code: "04",
    name: "Sculptural Iron",
    detail: "Matte powder-coated silhouettes anchor modern living rooms, studios, and minimalist reading spaces.",
  },
]

export default async function AboutPage() {
  const theme = getTheme()
  if (theme.id === "forlz-craft") {
    const language = await getShopLanguage()
    return <article className="content-container max-w-3xl py-16"><p>{label(language,"Studio")}</p><h1 className="font-shop-heading text-4xl my-5">{theme.storeName}</h1><p>{label(language,theme.hero.subtitle)}</p><LocalizedClientLink href="/store" className="inline-block underline mt-6">{label(language,"Collection")} →</LocalizedClientLink></article>
  }
  return (
    <div className="bg-shop-bg text-shop-fg">
      <section className="border-b border-shop-border bg-white">
        <div className="content-container py-16 small:py-24 grid grid-cols-1 small:grid-cols-2 gap-12 items-center">
          <div className="flex flex-col gap-5">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-shop-primary">
              Forlz North · Architectural Lighting Studio
            </p>
            <h1 className="font-shop-heading text-4xl small:text-5xl font-normal leading-[1.12] tracking-tight text-grey-90">
              We do not begin with fixtures. We begin with how a home should feel.
            </h1>
            <p className="text-base text-grey-60 leading-relaxed max-w-xl">
              Forlz North brings Nordic restraint and modern sculptural lighting together—pairing
              layered anti-glare silhouettes, enduring materials, and transparent international
              service for thoughtful residential and interior projects.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <LocalizedClientLink
                href="/store"
                className="inline-flex items-center justify-center rounded-full bg-shop-primary text-shop-primary-fg px-6 py-3 text-sm font-medium hover:opacity-90 transition"
              >
                Explore All Lighting
              </LocalizedClientLink>
              <LocalizedClientLink
                href="/contact"
                className="inline-flex items-center justify-center rounded-full border border-grey-30 px-6 py-3 text-sm font-medium text-grey-90 hover:border-grey-90 transition"
              >
                Discuss a Project
              </LocalizedClientLink>
            </div>
          </div>
          <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-shop-muted shadow-sm">
            <Image
              src="https://cdn.shopify.com/s/files/1/0704/2534/6105/files/1790144470004.jpg?width=1200"
              alt="Forlz North layered pendant light illuminated above a calm dining table"
              fill
              sizes="(max-width: 1024px) 100vw, 50vw"
              className="object-cover"
            />
          </div>
        </div>
      </section>

      <section className="content-container py-16 small:py-20">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-shop-primary mb-3">
          01 / Our Point of View
        </p>
        <h2 className="font-shop-heading text-3xl text-grey-90 font-normal mb-10">
          Three quiet ideas behind every piece we select.
        </h2>
        <div className="grid grid-cols-1 small:grid-cols-3 gap-6">
          {PILLARS.map((p) => (
            <div
              key={p.num}
              className="bg-white rounded-2xl border border-shop-border p-7 flex flex-col gap-3"
            >
              <span className="text-xs font-mono text-shop-primary font-semibold">{p.num}</span>
              <h3 className="font-shop-heading text-2xl text-grey-90 font-normal">{p.title}</h3>
              <p className="text-sm font-medium text-grey-70">{p.tagline}</p>
              <p className="text-sm text-grey-60 leading-6">{p.copy}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-white border-y border-shop-border">
        <div className="content-container py-16 small:py-20">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-shop-primary mb-3">
            02 / Material &amp; Mood
          </p>
          <h2 className="font-shop-heading text-3xl text-grey-90 font-normal mb-10">
            Materials shape atmosphere.
          </h2>
          <div className="grid grid-cols-1 xsmall:grid-cols-2 small:grid-cols-4 gap-6">
            {MATERIALS.map((m) => (
              <div key={m.code} className="rounded-xl border border-grey-20 p-6 bg-shop-bg/50">
                <span className="text-xs font-mono text-grey-50">{m.code}</span>
                <h3 className="font-semibold text-grey-90 mt-2 mb-2">{m.name}</h3>
                <p className="text-sm text-grey-60 leading-6">{m.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="content-container py-16 text-center">
        <h2 className="font-shop-heading text-2xl small:text-3xl text-grey-90 font-normal mb-4">
          Backed by transparent global shipping &amp; 2-year warranty.
        </h2>
        <p className="text-grey-60 max-w-xl mx-auto mb-7 text-sm leading-6">
          Every order over $50 ships free with insured parcel protection, 24-hour free order edits,
          30-day mail-in returns, and dedicated weekday specialist support.
        </p>
        <div className="flex flex-wrap justify-center gap-4 text-sm">
          <LocalizedClientLink href="/shipping" className="underline text-shop-primary">
            Shipping Policy
          </LocalizedClientLink>
          <LocalizedClientLink href="/returns" className="underline text-shop-primary">
            Returns &amp; Refunds
          </LocalizedClientLink>
          <LocalizedClientLink href="/warranty" className="underline text-shop-primary">
            2-Year Warranty
          </LocalizedClientLink>
          <LocalizedClientLink href="/payment-method" className="underline text-shop-primary">
            Payment Security
          </LocalizedClientLink>
        </div>
      </section>
    </div>
  )
}
