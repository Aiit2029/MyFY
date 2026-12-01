import { Suspense } from "react"
import { listLocales } from "@lib/data/locales"
import { getLocale } from "@lib/data/locale-actions"
import { listRegions } from "@lib/data/regions"
import { StoreRegion } from "@medusajs/types"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import CartButton from "@modules/layout/components/cart-button"
import AiShoppingAssistant from "@modules/layout/components/ai-shopping-assistant"
import Search from "@modules/layout/components/search"
import SideMenu from "@modules/layout/components/side-menu"
import Image from "next/image"
import { getTheme } from "@themes"
import { getShopLanguage } from "@lib/market/server"
import { label } from "@lib/market/labels"
import styles from "./north-nav.module.css"

export default async function Nav() {
  const theme = getTheme()
  const [regions, locales, currentLocale, language] = await Promise.all([
    listRegions().then((regions: StoreRegion[]) => regions),
    listLocales(),
    getLocale(),
    getShopLanguage(),
  ])

  if (theme.id === "forlz-north") {
    return (
      <header className={styles.header}>
        <nav aria-label="Main navigation" className={styles.nav}>
          <LocalizedClientLink href="/" className={styles.wordmark} data-testid="nav-store-link">
            <svg viewBox="0 0 36 32" width="36" height="32" aria-hidden="true" focusable="false">
              <g fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 1v7.5m-2.5 3V9h5v2.5" />
                <path d="M6.5 17c3.2-3.6 7-5.2 11.5-5.2s8.3 1.6 11.5 5.2h-23Z" />
                <path d="m11.2 17.2-8.4 4.7h30.4l-8.4-4.7M9.5 22.1c1.9 3.2 4.7 5 8.5 5s6.6-1.8 8.5-5m-12 5c.6 1.3 1.8 2 3.5 2s2.9-.7 3.5-2" />
              </g>
            </svg>
            <span>{theme.storeName}</span>
          </LocalizedClientLink>
          <ul className={styles.links}>
            {theme.nav.filter((link) => link.href !== "/search").map((link) => (
              <li key={link.href}>
                <LocalizedClientLink href={link.href}>{label(language,link.label)}</LocalizedClientLink>
              </li>
            ))}
          </ul>
          <div className={styles.utilities}>
            <div className={styles.concierge}><AiShoppingAssistant inNorthHeader /></div>
            <div className={styles.menu}>
              <SideMenu
                studioMarkets
                regions={regions}
                locales={locales}
                currentLocale={currentLocale}
                navLinks={theme.nav}
                storeName={theme.storeName}
              />
            </div>
            <Search language={language} />
            <LocalizedClientLink href="/account" className={styles.account}>{label(language,"Account")}</LocalizedClientLink>
            <div className={styles.cart}>
              <Suspense fallback={<LocalizedClientLink href="/cart" data-testid="nav-cart-link">{label(language,"Cart")} (0)</LocalizedClientLink>}>
                <CartButton />
              </Suspense>
            </div>
          </div>
        </nav>
      </header>
    )
  }

  return (
    <div className="sticky top-0 inset-x-0 z-50 group">
      {theme.announcement && (
        <div className="bg-shop-primary text-shop-primary-fg text-center px-4 py-2 text-[11px] small:text-xs tracking-wide font-medium">
          {label(language,theme.announcement)}
        </div>
      )}
      <header className="relative h-16 small:h-[72px] mx-auto border-b border-shop-border bg-shop-bg/95 backdrop-blur-md duration-200">
        <nav className="content-container text-shop-fg flex items-center justify-between w-full h-full text-sm gap-4">
          {/* Left: Mobile Menu (<1280px) OR Desktop Primary Nav (>=1280px) — never duplicated */}
          <div className="flex items-center gap-x-6 h-full flex-1 basis-0">
            <div className={`h-full flex items-center ${theme.id === "forlz-craft" ? "" : "medium:hidden"}`}>
              <SideMenu
                studioMarkets={theme.id === "forlz-craft"}
                regions={regions}
                locales={locales}
                currentLocale={currentLocale}
                navLinks={theme.nav}
                storeName={theme.storeName}
              />
            </div>
            <div className="hidden medium:flex items-center gap-x-6">
              {theme.nav.slice(0, 3).map((link) => (
                <LocalizedClientLink
                  key={link.href}
                  href={link.href}
                  className="text-xs uppercase tracking-[0.14em] text-grey-70 hover:text-shop-fg transition-colors whitespace-nowrap"
                >
                  {label(language,link.label)}
                </LocalizedClientLink>
              ))}
            </div>
          </div>

          {/* Center: Brand Logo */}
          <div className="flex items-center h-full shrink-0">
            <LocalizedClientLink
              href="/"
              className="flex items-center gap-2.5 hover:opacity-85 transition-opacity"
              data-testid="nav-store-link"
            >
              <Image
                src={theme.logo.path}
                alt={theme.logo.alt}
                width={110}
                height={30}
                priority
                className="h-7 w-auto"
              />
              <span className="font-shop-heading text-lg tracking-wide text-shop-fg hidden xsmall:inline">
                {theme.storeName}
              </span>
            </LocalizedClientLink>
          </div>

          {/* Right: Secondary Nav + Search (always 1-tap on mobile too!) + Account + Cart */}
          <div className="flex items-center gap-x-3 small:gap-x-5 min-w-0 h-full flex-1 basis-0 justify-end">
            <div className="hidden medium:flex items-center gap-x-5">
              {theme.nav.slice(3).map((link) => (
                <LocalizedClientLink
                  key={link.href}
                  href={link.href}
                  className="text-xs uppercase tracking-[0.14em] text-grey-70 hover:text-shop-fg transition-colors whitespace-nowrap"
                >
                  {label(language,link.label)}
                </LocalizedClientLink>
              ))}
            </div>
            <div className="flex items-center gap-x-3 small:gap-x-5">
              {!theme.nav.some((link) => link.href === "/search") && (
                <span className="text-xs uppercase tracking-[0.14em] text-grey-70 hover:text-shop-fg">
                  <Search language={language} />
                </span>
              )}
              <LocalizedClientLink
                href="/account"
                className="hidden small:inline text-xs uppercase tracking-[0.14em] text-grey-70 hover:text-shop-fg transition-colors"
              >
                {label(language,"Account")}
              </LocalizedClientLink>
            </div>
            <Suspense
              fallback={
                <LocalizedClientLink
                  className="hover:text-ui-fg-base flex gap-2 text-xs uppercase tracking-[0.14em]"
                  href="/cart"
                  data-testid="nav-cart-link"
                >
                  {label(language,"Cart")} (0)
                </LocalizedClientLink>
              }
            >
              <CartButton />
            </Suspense>
          </div>
        </nav>
      </header>
    </div>
  )
}
