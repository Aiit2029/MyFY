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
  id: "test-shop-b",
  storeName: "TEST Shop B · Copper Lights (TEST)",
  seoSiteName: "TEST Shop B",
  logo: { path: "/themes/test-shop-b/logo.svg", alt: "TEST Shop B logo" },
  colors: {
    background: "#211b19",
    foreground: "#fff1e6",
    primary: "#c66b32",
    primaryForeground: "#211b19",
    accent: "#e5a66b",
    muted: "#3b2b24",
    border: "#74513c",
  },
  font: { body: "Trebuchet MS, sans-serif", heading: "Arial, sans-serif" },
  hero: {
    title: "Warm light, bold mood",
    subtitle: "TEST copper tones for expressive rooms.",
    ctaLabel: "Explore TEST lights",
    ctaHref: "/store",
  },
  home: { featuredTitle: "TEST catalog", featuredSubtitle: "Synthetic products · USD · Manual payment" },
  ...shared,
}
