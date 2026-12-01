import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { getTheme } from "@themes"

export default function Hero() {
  const theme = getTheme()
  return (
    <div className="h-[68vh] w-full border-b border-shop-border relative bg-shop-muted">
      <div className="absolute inset-0 z-10 flex flex-col justify-center items-center text-center px-6 small:p-24 gap-6">
        <div className="max-w-2xl">
          <h1 className="font-shop-heading text-4xl small:text-5xl leading-tight text-shop-fg font-normal">{theme.hero.title}</h1>
          <p className="mt-4 text-base small:text-lg text-grey-70 leading-relaxed">{theme.hero.subtitle}</p>
        </div>
        <LocalizedClientLink href={theme.hero.ctaHref} className="inline-flex items-center justify-center rounded-full bg-shop-primary text-shop-primary-fg px-7 py-3 text-sm font-medium hover:opacity-90 transition">
          {theme.hero.ctaLabel}
        </LocalizedClientLink>
      </div>
    </div>
  )
}
