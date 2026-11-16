import { getBaseURL } from "@lib/util/env"
import { Metadata } from "next"
import "styles/globals.css"
import { getTheme } from "@themes"
const theme = getTheme()

export const metadata: Metadata = {
  metadataBase: new URL(getBaseURL()),
  title: { default: theme.storeName, template: `%s | ${theme.seoSiteName}` },
  description: theme.hero.subtitle,
  openGraph: { siteName: theme.seoSiteName },
  twitter: { card: "summary", title: theme.storeName, description: theme.hero.subtitle },
}

export default function RootLayout(props: { children: React.ReactNode }) {
  return (
    <html lang="en" data-mode="light" style={{"--myfy-bg": theme.colors.background, "--myfy-fg": theme.colors.foreground, "--myfy-primary": theme.colors.primary, "--myfy-primary-foreground": theme.colors.primaryForeground, "--myfy-accent": theme.colors.accent, "--myfy-muted": theme.colors.muted, "--myfy-border": theme.colors.border, "--myfy-font-body": theme.font.body, "--myfy-font-heading": theme.font.heading } as React.CSSProperties}>
      <head>
        <link rel="ucp" href="/.well-known/ucp" />
      </head>
      <body>
        <main className="relative">{props.children}</main>
      </body>
    </html>
  )
}
