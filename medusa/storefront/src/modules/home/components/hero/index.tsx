import Image from "next/image"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { getTheme } from "@themes"

const FLAGSHIP_HANDLE =
  "danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room"

const Hero = () => {
  const theme = getTheme()
  const isNorth = theme.id === "forlz-north"

  if (!isNorth) {
    return (
      <div className="h-[68vh] w-full border-b border-shop-border relative bg-shop-muted">
        <div className="absolute inset-0 z-10 flex flex-col justify-center items-center text-center px-6 small:p-24 gap-6">
          <div className="max-w-2xl">
            <h1 className="font-shop-heading text-4xl small:text-5xl leading-tight text-shop-fg font-normal">
              {theme.hero.title}
            </h1>
            <p className="mt-4 text-base small:text-lg text-grey-70 leading-relaxed">
              {theme.hero.subtitle}
            </p>
          </div>
          <LocalizedClientLink
            href={theme.hero.ctaHref}
            className="inline-flex items-center justify-center rounded-full bg-shop-primary text-shop-primary-fg px-7 py-3 text-sm font-medium hover:opacity-90 transition"
          >
            {theme.hero.ctaLabel}
          </LocalizedClientLink>
        </div>
      </div>
    )
  }

  return (
    <section className="relative w-full min-h-[600px] small:min-h-[76vh] flex items-center overflow-hidden bg-[#111923] text-white border-b border-shop-border">
      <Image
        src="https://cdn.shopify.com/s/files/1/0704/2534/6105/files/1790144470004.jpg?width=1600"
        alt="Forlz North Danish Design Pendant Light glowing warmly over a minimalist dining room"
        fill
        priority
        sizes="100vw"
        className="object-cover object-center opacity-70 scale-[1.01]"
      />
      <div className="absolute inset-0 bg-gradient-to-r from-[#0d1520]/90 via-[#0d1520]/60 to-[#0d1520]/20" />

      <div className="content-container relative z-10 py-20 small:py-28">
        <div className="max-w-2xl flex flex-col gap-6">
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-white/10 backdrop-blur-sm px-4 py-1.5 text-xs uppercase tracking-[0.2em] text-white/90">
            Forlz North · Nordic Lighting Studio
          </span>
          <h1 className="font-shop-heading text-4xl small:text-6xl font-normal leading-[1.08] tracking-tight text-white">
            {theme.hero.title}
          </h1>
          <p className="text-base small:text-lg text-white/80 leading-relaxed max-w-xl">
            {theme.hero.subtitle}
          </p>
          <div className="flex flex-wrap items-center gap-3.5 pt-2">
            <LocalizedClientLink
              href={`/products/${FLAGSHIP_HANDLE}`}
              className="inline-flex items-center justify-center rounded-full bg-white text-[#111827] px-7 py-3.5 text-sm font-semibold hover:bg-white/90 transition shadow-sm"
            >
              View Signature Pendant →
            </LocalizedClientLink>
            <LocalizedClientLink
              href={theme.hero.ctaHref}
              className="inline-flex items-center justify-center rounded-full border border-white/40 bg-white/10 backdrop-blur-sm text-white px-7 py-3.5 text-sm font-medium hover:bg-white/20 transition"
            >
              {theme.hero.ctaLabel}
            </LocalizedClientLink>
          </div>

          <div className="grid grid-cols-3 gap-6 pt-8 mt-4 border-t border-white/15 max-w-lg text-xs">
            <div>
              <p className="text-lg font-shop-heading text-white">20 Finishes</p>
              <p className="text-white/65 mt-0.5">Layered Nordic palette</p>
            </div>
            <div>
              <p className="text-lg font-shop-heading text-white">110V–240V</p>
              <p className="text-white/65 mt-0.5">Global voltage ready</p>
            </div>
            <div>
              <p className="text-lg font-shop-heading text-white">2-Year</p>
              <p className="text-white/65 mt-0.5">Insured warranty</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

export default Hero
