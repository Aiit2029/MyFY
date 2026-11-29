import type { ShopTheme } from "./types.ts"

export const theme: ShopTheme = {
  id: "forlz-north",
  storeName: "Forlz North",
  seoSiteName: "Forlz North · Modern Architectural Lighting",
  announcement:
    "Free Insured Shipping on Orders Over $50 · 30-Day Returns · 2-Year Warranty · Alipay Checkout",
  logo: {
    path: "/themes/forlz-north/logo.svg",
    alt: "Forlz North logo",
  },
  colors: {
    background: "#f8f7f4",
    foreground: "#111827",
    primary: "#162436",
    primaryForeground: "#ffffff",
    accent: "#2563eb",
    muted: "#eeebe5",
    border: "#e2ddd5",
  },
  font: {
    body: "Inter, system-ui, -apple-system, sans-serif",
    heading: "Georgia, Cambria, 'Times New Roman', serif",
  },
  hero: {
    title: "Modern lighting for thoughtful homes.",
    subtitle:
      "Layered Nordic pendants, mouth-blown milk glass, and sculptural flush mounts engineered for calm atmosphere and universal 110V–240V living.",
    ctaLabel: "Explore All Lighting",
    ctaHref: "/store",
  },
  home: {
    featuredTitle: "Signature Lighting Collection",
    featuredSubtitle:
      "Curated architectural fixtures crafted in spun aluminum, opal glass, brushed brass, and travertine.",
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
      "Support: support@forlz.com · Mon–Fri, 9:00 AM–6:00 PM (GMT+8) · Worldwide 110V–240V Fixtures",
    copyright: "© 2026 Forlz North Architectural Lighting. All rights reserved.",
  },
}
