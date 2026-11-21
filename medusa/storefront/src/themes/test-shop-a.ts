import type { ShopTheme } from "./types.ts"
const shared = {
  nav: [
    { label: "Shop", href: "/store" },
    { label: "Account", href: "/account" },
  ],
  footer: {
    columns: [
      {
        title: "Explore",
        links: [
          { label: "Shop", href: "/store" },
          { label: "Search", href: "/search" },
        ],
      },
      {
        title: "Help",
        links: [
          { label: "Account", href: "/account" },
          { label: "Cart", href: "/cart" },
        ],
      },
    ],
    contactText: "A synthetic TEST storefront for local verification.",
    copyright: "TEST demo storefront · No real purchases",
  },
}
export const theme: ShopTheme = {
  id: "test-shop-a",
  storeName: "TEST Shop A · Harbor Lamps (TEST)",
  seoSiteName: "TEST Shop A",
  logo: { path: "/themes/test-shop-a/logo.svg", alt: "TEST Shop A logo" },
  colors: {
    background: "#eef5fb",
    foreground: "#102a43",
    primary: "#1769aa",
    primaryForeground: "#ffffff",
    accent: "#8ecae6",
    muted: "#d9eaf7",
    border: "#b8d4e8",
  },
  font: { body: "system-ui, sans-serif", heading: "Georgia, serif" },
  hero: {
    title: "Light your harbor",
    subtitle: "TEST lighting for calm, considered spaces.",
    ctaLabel: "Browse the TEST collection",
    ctaHref: "/store",
  },
  home: { featuredTitle: "TEST catalog", featuredSubtitle: "Synthetic products · USD · Manual payment" },
  ...shared,
}
