import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { getTheme } from "@themes"

export default function Footer() {
  const theme = getTheme()
  return (
    <footer className="bg-shop-primary text-shop-primary-fg border-t border-shop-border">
      <div className="content-container py-16">
        <div className="grid grid-cols-1 small:grid-cols-[1.4fr_repeat(3,minmax(0,1fr))] gap-10 pb-12 border-b border-white/15">
          <div className="flex flex-col gap-4 max-w-sm">
            <p className="font-shop-heading text-2xl tracking-wide">
              {theme.storeName}
            </p>
            <p className="text-sm text-white/75 leading-relaxed">
              {theme.hero.subtitle}
            </p>
            <p className="text-xs text-white/70 leading-6">
              {theme.footer.contactText}
            </p>
          </div>

          {theme.footer.columns.map((column) => (
            <section key={column.title} className="flex flex-col gap-3">
              <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-white/60">
                {column.title}
              </h2>
              <ul className="flex flex-col gap-2.5 text-sm text-white/85">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <LocalizedClientLink
                      href={link.href}
                      className="hover:text-white hover:underline underline-offset-4 transition-colors"
                    >
                      {link.label}
                    </LocalizedClientLink>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="pt-8 flex flex-col small:flex-row items-start small:items-center justify-between gap-4 text-xs text-white/65">
          <p>{theme.footer.copyright}</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-white/20 px-3 py-1 text-white/85">
              Alipay · 支付宝 Verified
            </span>
            <span className="rounded-full border border-white/20 px-3 py-1 text-white/85">
              110V–240V Worldwide
            </span>
            <span className="rounded-full border border-white/20 px-3 py-1 text-white/85">
              2-Year Warranty
            </span>
            <span className="rounded-full border border-white/20 px-3 py-1 text-white/85">
              HTTPS Encrypted
            </span>
          </div>
        </div>
      </div>
    </footer>
  )
}
