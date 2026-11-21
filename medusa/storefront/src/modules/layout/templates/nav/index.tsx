import { Suspense } from "react"

import { listLocales } from "@lib/data/locales"
import { getLocale } from "@lib/data/locale-actions"
import { listRegions } from "@lib/data/regions"
import { StoreRegion } from "@medusajs/types"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import CartButton from "@modules/layout/components/cart-button"
import Search from "@modules/layout/components/search"
import SideMenu from "@modules/layout/components/side-menu"
import Image from "next/image"
import { getTheme } from "@themes"

export default async function Nav() {
  const theme = getTheme()
  const [regions, locales, currentLocale] = await Promise.all([
    listRegions().then((regions: StoreRegion[]) => regions),
    listLocales(),
    getLocale(),
  ])

  return (
    <div className="sticky top-0 inset-x-0 z-50 group">
      {theme.announcement && (
        <div className="bg-shop-primary text-shop-primary-fg text-center p-2">
          {theme.announcement}
        </div>
      )}
      <header className="relative h-16 mx-auto border-b duration-200 bg-shop-bg border-shop-border">
        <nav className="content-container txt-xsmall-plus text-shop-fg flex items-center justify-between w-full h-full text-small-regular">
          <div className="flex-1 basis-0 h-full flex items-center">
            <div className="h-full">
              <SideMenu
                regions={regions}
                locales={locales}
                currentLocale={currentLocale}
                navLinks={theme.nav}
                storeName={theme.storeName}
              />
            </div>
          </div>

          <div className="flex items-center h-full">
            <LocalizedClientLink
              href="/"
              className="txt-compact-xlarge-plus hover:text-ui-fg-base uppercase"
              data-testid="nav-store-link"
            >
              <Image
                src={theme.logo.path}
                alt={theme.logo.alt}
                width={120}
                height={32}
                priority
              />
              <span className="hidden small:block text-sm">{theme.storeName}</span>
            </LocalizedClientLink>
          </div>

          <div className="flex items-center gap-x-3 small:gap-x-6 min-w-0 h-full flex-1 basis-0 justify-end">
            <div className="hidden small:flex items-center gap-x-4">
            {theme.nav.map((link) => (
              <LocalizedClientLink key={link.href} href={link.href}>
                {link.label}
              </LocalizedClientLink>
            ))}
            {!theme.nav.some(link => link.href === "/search") && <Search />}
            </div>
            <Suspense
              fallback={
                <LocalizedClientLink
                  className="hover:text-ui-fg-base flex gap-2"
                  href="/cart"
                  data-testid="nav-cart-link"
                >
                  Cart (0)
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
