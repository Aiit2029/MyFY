"use client"

import { useEffect, useState } from "react"
import type { Locale, Site } from "./design"
import type { Catalog } from "./catalog"
import { connectPreview, type PreviewState } from "./bridge"
import { labels } from "./labels"
import StudioHome from "./home"
import styles from "./home.module.css"

type Props = { site: Site; initialLocale: Locale; countryCode: string; origin: string; mediaBase: string | null; catalog: Catalog }

export default function PreviewFrame({ site, initialLocale, countryCode, origin, mediaBase, catalog }: Props) {
  const [state, show] = useState<PreviewState>({ kind: "waiting" })
  useEffect(() => connectPreview(window, document.referrer, origin, site, mediaBase, show), [origin, site, mediaBase])
  if (state.kind !== "design") return <div className={styles.notice} role="status" lang={initialLocale}>{labels[initialLocale][state.kind]}</div>
  return <StudioHome site={site} locale={state.locale} countryCode={countryCode} design={state.design} catalog={catalog} preview />
}
