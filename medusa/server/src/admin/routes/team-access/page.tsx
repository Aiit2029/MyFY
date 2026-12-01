import { defineRouteConfig } from "@medusajs/admin-sdk"
import { UserGroup } from "@medusajs/icons"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { interfaceLocale, remember } from "../../site-studio/model"
import type { Locale } from "../../site-studio/model"
import { LanguageField, Notice } from "../../site-studio/ui"
import { loadTeam, TeamError } from "../../team-access/api"
import type { Directory } from "../../team-access/api"
import { OwnerWorkspace } from "../../team-access/workspace"
import { teamText } from "../../team-access/strings"
import "../../site-studio/studio.css"
import "../../team-access/team.css"

type Page = { state: "loading" | "unavailable" | "readError" } | { state: "ready"; directory: Directory }

export default function TeamAccess() {
  const { i18n } = useTranslation()
  const [chosenLocale, setLocale] = useState<Locale | null>(null)
  const locale = chosenLocale ?? interfaceLocale(i18n.language), say = teamText(locale)
  const [page, setPage] = useState<Page>({ state: "loading" })
  const [request, setRequest] = useState<{ id?: string; created?: boolean }>({})
  useEffect(() => {
    const controller = new AbortController()
    void loadTeam(AbortSignal.any([controller.signal, AbortSignal.timeout(30000)])).then(directory => {
      if (controller.signal.aborted) return
      if (request.id && !directory.employees.some(employee => employee.id === request.id)) throw new TeamError(502)
      setPage({ state: "ready", directory })
    }).catch(error => {
      if (!controller.signal.aborted) setPage({ state: error instanceof TeamError && [401, 403, 404].includes(error.status) ? "unavailable" : "readError" })
    })
    return () => controller.abort()
  }, [request])
  const reload = (id?: string, created?: boolean) => { setPage({ state: "loading" }); setRequest({ id, created }) }
  return <div className="myfy-studio myfy-team" lang={locale} data-testid="team-access">
    <header className="studio-header"><div className="studio-heading"><span className="studio-sign" aria-hidden="true"><UserGroup /></span>
      <div><h1>{say("title")}</h1>{page.state === "ready" && <p>{say("intro")}</p>}</div></div>
      <div data-testid="team-language"><LanguageField value={locale} label={say("language")} onChange={value => { remember("language", value); setLocale(value) }} /></div>
    </header>
    {page.state === "ready" ? <OwnerWorkspace initial={page.directory} preferred={request.id} created={!!request.created} say={say} reload={reload} unavailable={() => setPage({ state: "unavailable" })} />
      : page.state === "loading" ? <Notice>{say("loading")}</Notice> : <Notice error><span>{say(page.state)}</span>
        <button type="button" className="studio-button" onClick={() => reload()}>{say("retry")}</button></Notice>}
  </div>
}

export const config = defineRouteConfig({ label: "team", translationNs: "myfyStudio", icon: UserGroup, rank: 1 })
