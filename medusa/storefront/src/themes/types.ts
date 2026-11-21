export type ShopTheme = {
  id: string
  storeName: string
  seoSiteName: string
  logo: { path: string; alt: string }
  colors: {
    background: string
    foreground: string
    primary: string
    primaryForeground: string
    accent: string
    muted: string
    border: string
  }
  font: { body: string; heading: string }
  hero: { title: string; subtitle: string; ctaLabel: string; ctaHref: string }
  nav: { label: string; href: string }[]
  footer: {
    columns: { title: string; links: { label: string; href: string }[] }[]
    contactText: string
    copyright: string
  }
  home?: { featuredTitle: string; featuredSubtitle: string }
  announcement?: string
}
