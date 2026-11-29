import type { ShopTheme } from "./types.ts"

export const theme: ShopTheme = {
  id: "nordic-lumina",
  storeName: "Nordic Lumina",
  seoSiteName: "Nordic Lumina · Architectural Lighting",
  announcement:
    "MyFY Multi-Shop Flagship Demo · Hybrid RAG AI Assistant & Alipay Sandbox Ready",
  logo: {
    path: "/themes/nordic-lumina/logo.svg",
    alt: "Nordic Lumina logo",
  },
  colors: {
    background: "#f8fafc",
    foreground: "#0f172a",
    primary: "#1e3a5f",
    primaryForeground: "#ffffff",
    accent: "#3b82f6",
    muted: "#e2e8f0",
    border: "#cbd5e1",
  },
  font: {
    body: "Inter, system-ui, -apple-system, sans-serif",
    heading: "Georgia, Cambria, 'Times New Roman', serif",
  },
  hero: {
    title: "Architectural light for calm spaces",
    subtitle:
      "Scandinavian opal glass and brushed brass fixtures, powered by Medusa v2 multi-shop commerce and Hybrid RAG AI concierge.",
    ctaLabel: "Explore the collection",
    ctaHref: "/store",
  },
  home: {
    featuredTitle: "Signature Lighting",
    featuredSubtitle: "Curated architectural fixtures · USD & EUR · Alipay Sandbox Demo",
  },
  nav: [
    { label: "Shop", href: "/store" },
    { label: "Account", href: "/account" },
  ],
  footer: {
    columns: [
      {
        title: "Explore",
        links: [
          { label: "All Lighting", href: "/store" },
          { label: "Search", href: "/search" },
          { label: "Shipping", href: "/shipping" },
        ],
      },
      {
        title: "Customer Care",
        links: [
          { label: "Account", href: "/account" },
          { label: "Cart", href: "/cart" },
          { label: "Returns & Warranty", href: "/returns" },
        ],
      },
    ],
    contactText: "Nordic Lumina Flagship Demo Store · Powered by MyFY Medusa v2 Platform",
    copyright: "© 2026 Nordic Lumina (MyFY Portfolio Demo · Non-commercial)",
  },
}
