import type { Metadata } from "next"
import { headers } from "next/headers"
import { getRegion } from "@lib/data/regions"
import { getTheme } from "@themes"
import { trustedOrigin, hasStudioReferrer } from "@modules/site-studio/bridge"
import { isLocale, studioSite } from "@modules/site-studio/design"
import { getStudioCatalog, studioMediaBase } from "@modules/site-studio/server"
import { labels } from "@modules/site-studio/labels"
import PreviewFrame from "@modules/site-studio/preview-frame"
import styles from "@modules/site-studio/home.module.css"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Studio preview", robots: { index: false, follow: false, nocache: true } }

type Props = { params: Promise<{ countryCode: string }>; searchParams: Promise<{ lang?: string | string[] }> }
export default async function PreviewPage({ params, searchParams }: Props) {
  const [{ countryCode }, query, incoming] = await Promise.all([params, searchParams, headers()])
  const locale = isLocale(query.lang) ? query.lang : "en"
  const site = studioSite(getTheme().id)
  const origin = trustedOrigin(process.env.STUDIO_ADMIN_ORIGIN)
  const destination = incoming.get("sec-fetch-dest")
  const notice = (message: string) => <div className={styles.notice} role="status" lang={locale}>{message}</div>
  if (!site || !origin || (destination && destination !== "iframe") || !hasStudioReferrer(incoming.get("referer"), origin)) return notice(labels[locale].forbidden)
  const region = /^[a-z]{2}$/.test(countryCode) ? await getRegion(countryCode).catch(() => null) : null
  if (!region) return notice(labels[locale].region)
  const catalog = await getStudioCatalog(site, region, countryCode, locale)
  return <PreviewFrame key={`${site}-${countryCode}-${locale}`} site={site} countryCode={countryCode} origin={origin} mediaBase={studioMediaBase()} initialLocale={locale} catalog={catalog} />
}
