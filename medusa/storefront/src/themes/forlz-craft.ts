import type { ShopTheme } from "./types.ts"

export const theme: ShopTheme = {
  id: "forlz-craft",
  storeName: "Forlz Craft",
  seoSiteName: "Forlz Craft · Sculptural Home & Lamps",
  announcement:
    "Second Brand Storefront on Shared Medusa v2 Core · Independent Channel & AI Context",
  logo: {
    path: "/themes/forlz-craft/logo.svg",
    alt: "Forlz Craft logo",
  },
  colors: {
    background: "#faf6f0",
    foreground: "#1c1917",
    primary: "#2d5a43",
    primaryForeground: "#faf6f0",
    accent: "#c86d3b",
    muted: "#ede4d6",
    border: "#d6c7b2",
  },
  font: {
    body: "system-ui, -apple-system, 'Segoe UI', sans-serif",
    heading: "Palatino, 'Book Antiqua', Georgia, serif",
  },
  hero: {
    title: "Tactile ceramics & warm evening glow",
    subtitle:
      "Hand-finished terracotta, olive glaze, and woven linen shades crafted for intimate rooms.",
    ctaLabel: "Browse Forlz Craft",
    ctaHref: "/store",
  },
  home: {
    featuredTitle: "Studio Editions",
    featuredSubtitle: "Small-batch ceramics & warm accents · Dedicated Sales Channel",
  },
  nav: [
    { label: "Shop", href: "/store" },
    { label: "Account", href: "/account" },
  ],
  footer: {
    columns: [
      {
        title: "Studio",
        links: [
          { label: "Collection", href: "/store" },
          { label: "Search", href: "/search" },
          { label: "Shipping", href: "/shipping" },
        ],
      },
      {
        title: "Support",
        links: [
          { label: "Account", href: "/account" },
          { label: "Cart", href: "/cart" },
          { label: "Returns", href: "/returns" },
        ],
      },
    ],
    contactText: "Forlz Craft Demo Storefront · Multi-Brand Headless Commerce by MyFY",
    copyright: "© 2026 Forlz Craft (Portfolio Demo · Non-commercial)",
  },
}
