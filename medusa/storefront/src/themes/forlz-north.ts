import type { ShopTheme } from "./types.ts"

export const theme: ShopTheme = {
  id: "forlz-north",
  storeName: "Forlz North",
  seoSiteName: "Forlz North · Modern Architectural Lighting",
  logo: {
    path: "/themes/forlz-north/logo.svg",
    alt: "Forlz North logo",
  },
  colors: {
    background: "#f6f3ed",
    foreground: "#29271f",
    primary: "#29271f",
    primaryForeground: "#fffaf0",
    accent: "#96442e",
    muted: "#eae5da",
    border: "#cdc7ba",
  },
  font: {
    body: "system-ui, -apple-system, 'Segoe UI', sans-serif",
    heading: "Georgia, Cambria, 'Times New Roman', serif",
  },
  hero: {
    title: "Light for long dinners.",
    subtitle:
      "Explore pendants for the dining table, low-profile ceiling lights and smaller lamps for the bedside at Forlz North.",
    ctaLabel: "Explore All Lighting",
    ctaHref: "/store",
  },
  home: {
    featuredTitle: "From the collection",
    featuredSubtitle:
      "Explore the shapes, finishes and sizes in the North lighting collection.",
  },
  nav: [
    { label: "All Lighting", href: "/store" },
    {
      label: "Signature Pendant",
      href: "/products/danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room",
    },
    { label: "About", href: "/about" },
    { label: "FAQs", href: "/faq" },
    { label: "Contact", href: "/contact" },
  ],
  footer: {
    columns: [
      {
        title: "Explore",
        links: [
          { label: "All Lighting", href: "/store" },
          {
            label: "Danish Design Pendant",
            href: "/products/danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room",
          },
          { label: "Search Catalog", href: "/search" },
          { label: "About Forlz North", href: "/about" },
        ],
      },
      {
        title: "Customer Care",
        links: [
          { label: "Contact Us", href: "/contact" },
          { label: "FAQs", href: "/faq" },
          { label: "Payment Methods", href: "/payment-method" },
          { label: "My Account", href: "/account" },
          { label: "Shopping Cart", href: "/cart" },
        ],
      },
      {
        title: "Policies",
        links: [
          { label: "Shipping Policy", href: "/shipping" },
          { label: "Returns & Refunds", href: "/returns" },
          { label: "2-Year Warranty", href: "/warranty" },
          { label: "Privacy Policy", href: "/privacy" },
          { label: "Terms of Service", href: "/terms" },
        ],
      },
    ],
    contactText:
      "support@forlz.com · Mon–Fri, 9:00 AM–6:00 PM (GMT+8)",
    copyright: "© 2026 Forlz North Architectural Lighting. All rights reserved.",
  },
}
