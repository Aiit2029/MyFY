import { useEffect } from "react"
import { useTranslation } from "react-i18next"
import { Link, useLocation } from "react-router-dom"
import { apiRoot, readRegistry } from "../../../site-studio/api"
import { EditorPanel } from "../../../site-studio/editor"
import { chooseSite, interfaceLocale, managementPath, remember } from "../../../site-studio/model"
import { translator } from "../../../site-studio/strings"
import { Notice, ReadFailure, useRead } from "../../../site-studio/ui"
import "../../../site-studio/studio.css"

export default function StorefrontDesign() {
  const { i18n } = useTranslation(), { search } = useLocation()
  const locale = interfaceLocale(i18n.language), say = translator(locale)
  const selected = chooseSite(search, null)
  const from = new URLSearchParams(search).get("from") === "orders" ? "orders" : "products"
  const registry = useRead(apiRoot, readRegistry)
  const site = registry.value?.find(item => item.id === selected)
  useEffect(() => { if (site?.channelId) remember("site", site.id) }, [site])
  return <div className="myfy-studio studio-focus" lang={locale} data-site={site?.id} data-testid="studio-design">
    <header className="studio-focus-heading">
      <Link className="studio-back" to={selected ? managementPath(selected, from) : "/site-studio"}><span aria-hidden="true">←</span> {say("backToStudio")}</Link>
      <h1>{say("design")}</h1>{site && <span className="studio-active-site">{site.name}</span>}
    </header>
    {!selected ? <Notice error>{say("choose")}</Notice> : registry.error ? <ReadFailure error={registry.error} say={say} retry={registry.retry} /> : !registry.value ? <Notice>{say("loading")}</Notice> : !site?.channelId ? <Notice error>{say("channelMissing")}</Notice> : <EditorPanel key={`${site.id}:${site.channelId}`} site={site} say={say} />}
  </div>
}
