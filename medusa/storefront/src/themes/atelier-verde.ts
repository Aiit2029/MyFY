import type { ShopTheme } from "./types.ts"

export const theme: ShopTheme = {
  id: "atelier-verde",
  storeName: "Atelier Verde",
  seoSiteName: "Atelier Verde · Sculptural Home & Lamps",
  announcement:
    "Second Brand Storefront on Shared Medusa v2 Core · Independent Channel & AI Context",
  logo: {
    path: "/themes/atelier-verde/logo.svg",
    alt: "Atelier Verde logo",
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
    ctaLabel: "Browse Atelier Verde",
    ctaHref: "/store",
  },
  home: {
    featuredTitle: "Gallery Editions",
    featuredSubtitle: "Small-batch ceramics & warm accents · Dedicated Sales Channel",
  },
  nav: [
    { label: "Shop", href: "/store" },
    { label: "Account", href: "/account" },
  ],
  footer: {
    columns: [
      {
        title: "Atelier",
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
    contactText: "Atelier Verde Demo Storefront · Multi-Brand Headless Commerce by MyFY",
    copyright: "© 2026 Atelier Verde (MyFY Portfolio Demo · Non-commercial)",
  },
}
