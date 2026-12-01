import { defineRouteConfig } from "@medusajs/admin-sdk"
import { BuildingStorefront } from "@medusajs/icons"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom"
import { apiRoot, readRegistry } from "../../site-studio/api"
import { CommercePanel } from "../../site-studio/commerce-panel"
import { chooseSite, currentTab, designPath, interfaceLocale, managementPath, remember, savedPreference } from "../../site-studio/model"
import type { Locale } from "../../site-studio/model"
import { translator } from "../../site-studio/strings"
import { LanguageField, Notice, ReadFailure, useRead } from "../../site-studio/ui"
import "../../site-studio/studio.css"

export default function SiteStudio() {
  const { i18n } = useTranslation()
  const [uiLocale, setLocale] = useState(() => interfaceLocale(i18n.language))
  const [initialSite] = useState(() => savedPreference("site"))
  const say = translator(uiLocale)
  const { search } = useLocation()
  const navigate = useNavigate()
  const selected = chooseSite(search, initialSite)
  const tab = currentTab(search)
  const registry = useRead(apiRoot, readRegistry)
  const site = registry.value?.find(item => item.id === selected)
  useEffect(() => {
    if (!site) return
    remember("site", site.id)
    if (tab !== "design" && !new URLSearchParams(search).has("site")) void navigate(managementPath(site.id, tab), { replace: true })
  }, [site, tab, navigate, search])
  const changeLanguage = (value: Locale) => { setLocale(value); remember("language", value) }
  if (tab === "design" && selected) return <Navigate to={designPath(selected)} replace />
  return <div className="myfy-studio" lang={uiLocale} data-testid="site-studio" data-site={site?.id}>
    <header className="studio-header"><div className="studio-heading"><span className="studio-sign" aria-hidden="true"><BuildingStorefront /></span>
      <div><h1>{say("studio")}</h1><p>{say("intro")}</p></div></div>
      <LanguageField value={uiLocale} onChange={changeLanguage} label={say("language")} />
    </header>
    {registry.error ? <ReadFailure error={registry.error} say={say} retry={registry.retry} fallback="registryMissing" /> : !registry.value ? <Notice>{say("loading")}</Notice> : <>
      <section className="studio-switcher" aria-label={say("site")}><div><h2>{site ? say("current") : say("choose")}</h2>
        <div className="studio-brands">{registry.value.map(item => <Link className="studio-brand" data-brand={item.id} key={item.id} to={managementPath(item.id, tab === "orders" ? tab : "products")} aria-current={site?.id === item.id ? "true" : undefined}>
          <span className="studio-brand-mark" aria-hidden="true" />{item.name}
        </Link>)}</div></div>
        {site?.channelId && <Link className="studio-button" to={designPath(site.id, tab === "orders" ? tab : "products")}>{say("design")} <span aria-hidden="true">→</span></Link>}
      </section>
      {!site ? <p className="studio-choice-note">{say("chooseHint")}</p> : !site.channelId ? <Notice error>{say("channelMissing")}<button type="button" className="studio-button" onClick={registry.retry}>{say("retry")}</button></Notice> : <>
        <nav className="studio-tabs" aria-label={`${site.name} · ${say("studio")}`}>{(["products", "orders"] as const).map(section =>
          <Link key={section} to={managementPath(site.id, section)} aria-current={section === tab ? "page" : undefined}>{say(section)}</Link>)}</nav>
        <CommercePanel key={`${site.id}:${site.channelId}:${tab}`} site={site} channel={site.channelId} kind={tab === "orders" ? tab : "products"} locale={uiLocale} say={say} />
      </>}
    </>}
    <footer className="studio-footer"><small>{say("nativeLanguage")} <Link to="/settings/profile" className="studio-text-link">{say("profile")}</Link></small></footer>
  </div>
}

export const config = defineRouteConfig({ label: "studio", translationNs: "myfyStudio", icon: BuildingStorefront, rank: 0 })
