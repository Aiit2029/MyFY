import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { getTheme } from "@themes"
import styles from "./north-footer.module.css"
import { getShopLanguage } from "@lib/market/server"
import { label } from "@lib/market/labels"

export default async function Footer() {
  const theme = getTheme()
  const language = await getShopLanguage()

  if (theme.id === "forlz-north") {
    return (
      <footer className={styles.footer}>
        <div className={styles.inner}>
          <div className={styles.directory}>
            <section className={styles.contact}>
              <h2>{label(language,"Get in touch")}</h2>
              <p>{label(language,theme.footer.contactText)}</p>
            </section>
            <nav aria-label="Footer navigation" className={styles.columns}>
              {theme.footer.columns.map((column) => (
                <section key={column.title}>
                  <h2>{label(language,column.title)}</h2>
                  <ul>
                    {column.links.map((link) => (
                      <li key={link.href}>
                        <LocalizedClientLink href={link.href}>{label(language,link.label)}</LocalizedClientLink>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </nav>
          </div>
          <p className={styles.copyright}>{theme.footer.copyright}</p>
        </div>
      </footer>
    )
  }

  return (
    <footer className="bg-shop-primary text-shop-primary-fg border-t border-shop-border">
      <div className="content-container py-16">
        <div className="grid grid-cols-1 small:grid-cols-[1.4fr_repeat(3,minmax(0,1fr))] gap-10 pb-12 border-b border-white/15">
          <div className="flex flex-col gap-4 max-w-sm">
            <p className="font-shop-heading text-2xl tracking-wide">
              {theme.storeName}
            </p>
            <p className="text-sm text-white/75 leading-relaxed">
              {label(language,theme.hero.subtitle)}
            </p>
            <p className="text-xs text-white/70 leading-6">
              {label(language,theme.footer.contactText)}
            </p>
          </div>

          {theme.footer.columns.map((column) => (
            <section key={column.title} className="flex flex-col gap-3">
              <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-white/60">
                {label(language,column.title)}
              </h2>
              <ul className="flex flex-col gap-2.5 text-sm text-white/85">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <LocalizedClientLink
                      href={link.href}
                      className="hover:text-white hover:underline underline-offset-4 transition-colors"
                    >
                      {label(language,link.label)}
                    </LocalizedClientLink>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="pt-8 flex flex-col small:flex-row items-start small:items-center justify-between gap-4 text-xs text-white/65">
          <p>{theme.footer.copyright}</p>
          {theme.id !== "forlz-craft" && <div className="flex flex-wrap items-center gap-2">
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
          </div>}
        </div>
      </div>
    </footer>
  )
}
