import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { BuildingStorefront } from "@medusajs/icons"
import { useTranslation } from "react-i18next"
import { Link, useLocation } from "react-router-dom"
import { interfaceLocale } from "../site-studio/model"
import { translator } from "../site-studio/strings"
import "../site-studio/studio.css"

export default function SiteWorkspaceShortcut() {
  const { i18n } = useTranslation()
  const locale = interfaceLocale(i18n.language)
  const say = translator(locale)
  const kind = useLocation().pathname.split("/").includes("orders") ? "orders" : "products"
  return <section className="myfy-studio-shortcut" lang={locale} aria-label={say("studio")}><div className="studio-heading">
    <span className="studio-sign" aria-hidden="true"><BuildingStorefront /></span><div><h2>{say("openStudio")}</h2><small>{say("widgetHint")}</small></div></div>
    <div className="studio-actions">{(["north", "craft"] as const).map(id => <Link key={id} to={`/site-studio?site=${id}&tab=${kind}`} className="studio-button">
      {id === "north" ? "Forlz North" : "Forlz Craft"}</Link>)}</div></section>
}

export const config = defineWidgetConfig({ zone: ["product.list.before", "order.list.before"], id: "myfy-site-studio-shortcut" })
