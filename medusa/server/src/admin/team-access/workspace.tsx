import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useBlocker } from "react-router-dom"
import { Notice } from "../site-studio/ui"
import { createEmployee, roles, saveGrants, TeamError } from "./api"
import type { Directory, NewEmployee, Role } from "./api"
import { CreateDialog, DiscardDialog } from "./forms"
import type { Say, TeamKey } from "./strings"

type Props = { initial: Directory; preferred?: string; created: boolean; say: Say; reload: (id?: string, created?: boolean) => void; unavailable: () => void }
type Intent = { kind: "create" | "reload" } | { kind: "select"; id: string }
const hints = { viewer: "viewerHint", catalog: "catalogHint", orders: "ordersHint" } as const
const statusOf = (error: unknown) => error instanceof TeamError ? error.status : 0

export function OwnerWorkspace({ initial, preferred, created, say, reload, unavailable }: Props) {
  const { sites } = initial
  const [employees, setEmployees] = useState(initial.employees)
  const [selected, setSelected] = useState(preferred ?? employees[0]?.id ?? "")
  const employee = employees.find(item => item.id === selected)
  const [edits, setEdits] = useState(new Map<string, Role | "">())
  const saved = useMemo(() => new Map(employee?.grants.map(grant => [grant.siteId, grant.role])), [employee])
  const [filter, setFilter] = useState("")
  const query = filter.trim().toLowerCase()
  const visible = useMemo(() => sites.filter(site => `${site.id} ${site.name}`.toLowerCase().includes(query)), [sites, query])
  const [notice, setNotice] = useState<"saved" | "created" | null>(created ? "created" : null)
  const [saveIssue, setSaveIssue] = useState<"conflict" | "unconfirmed" | "saveRejected" | null>(null)
  const [createOpen, setCreateOpen] = useState(false), [createIssue, setCreateIssue] = useState<TeamKey | null>(null)
  const [intent, setIntent] = useState<Intent | null>(null)
  const [busy, setBusy] = useState(false), pending = useRef<AbortController | null>(null)
  const dirty = edits.size > 0, locked = saveIssue === "conflict" || saveIssue === "unconfirmed"
  const blocker = useBlocker(({ currentLocation, nextLocation }) => (dirty || !!pending.current) &&
    (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search))
  useEffect(() => {
    if (!dirty && !busy) return
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = "" }
    window.addEventListener("beforeunload", beforeUnload)
    return () => window.removeEventListener("beforeunload", beforeUnload)
  }, [dirty, busy])
  useEffect(() => { if (blocker.state === "blocked" && (busy || !dirty)) blocker.reset() }, [blocker, busy, dirty])
  useLayoutEffect(() => () => pending.current?.abort(), [])

  function perform(next: Intent) {
    setIntent(null); setEdits(new Map()); setSaveIssue(null); setNotice(null)
    if (next.kind === "select") { setSelected(next.id); setFilter("") }
    else if (next.kind === "create") { setCreateIssue(null); setCreateOpen(true) }
    else reload(selected)
  }
  function ask(next: Intent) {
    if (pending.current) return
    if (dirty) setIntent(next); else perform(next)
  }
  function change(siteId: string, role: Role | "") {
    if (locked || pending.current) return
    setEdits(current => {
      const next = new Map(current)
      if (role === (saved.get(siteId) ?? "")) next.delete(siteId); else next.set(siteId, role)
      return next
    })
    setSaveIssue(null); setNotice(null)
  }
  async function write(action: (signal: AbortSignal) => Promise<void>, onError: (status: number) => void) {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller; setBusy(true)
    try { await action(AbortSignal.any([controller.signal, AbortSignal.timeout(30000)])) }
    catch (error) {
      if (controller.signal.aborted) return
      const status = statusOf(error)
      if ([401, 403, 404].includes(status)) unavailable(); else onError(status)
    } finally { if (!controller.signal.aborted) { pending.current = null; setBusy(false) } }
  }
  function save() {
    if (!employee || !dirty || locked || pending.current) return
    const grants = sites.flatMap(({ id }) => {
      const role = edits.get(id) ?? saved.get(id)
      return role ? [{ siteId: id, role }] : []
    })
    setSaveIssue(null); setNotice(null)
    void write(async signal => {
      const version = await saveGrants(employee.id, employee.version, grants, signal)
      if (signal.aborted) return
      setEmployees(current => current.map(item => item.id === employee.id ? { ...item, version, grants } : item))
      setEdits(new Map()); setNotice("saved")
    }, status => setSaveIssue(status === 409 ? "conflict" : status === 400 || status === 422 ? "saveRejected" : "unconfirmed"))
  }
  function add(input: NewEmployee) {
    if (pending.current) return
    setCreateIssue(null)
    void write(async signal => {
      const id = await createEmployee(input, signal)
      if (!signal.aborted) reload(id, true)
    }, status => setCreateIssue(status === 409 ? "duplicate" : status === 400 || status === 422 ? "invalid" : "createUnknown"))
  }

  return <>
    <section className="studio-switcher team-switcher" aria-label={say("current")}>
      {employee ? <label className="studio-field team-person"><span>{say("current")}</span>
        <select data-testid="team-employee" disabled={busy} value={selected} onChange={event => ask({ kind: "select", id: event.target.value })}>
          {employees.map(item => <option key={item.id} value={item.id}>{item.name} · {item.email}</option>)}
        </select></label> : <div><h2>{say("noEmployees")}</h2><p>{say("createHint")}</p></div>}
      <button type="button" className="studio-button" disabled={busy} data-testid="team-add" onClick={() => ask({ kind: "create" })}>{say("add")}</button>
    </section>
    {employee && <section className="studio-commerce team-editor" aria-label={say("employeeAccess", { name: employee.name })}>
      <div className="studio-row team-editor-head"><div><h2>{say("employeeAccess", { name: employee.name })}</h2>
        <p>{employee.grants.length ? say("granted", { count: employee.grants.length, total: sites.length }) : say("noneGranted")}</p></div>
        {!!sites.length && <div className="studio-actions">{dirty && <small role="status">{say("unsaved")}</small>}
          <button type="button" data-testid="team-save" className="studio-button studio-primary" disabled={!dirty || busy || locked} onClick={save}>{say(busy && !createOpen ? "busy" : "save")}</button></div>}
      </div>
      {notice && <Notice>{say(notice, { name: employee.name })}</Notice>}
      {saveIssue && <Notice error><span>{say(saveIssue)}</span><button type="button" className="studio-button" onClick={() => ask({ kind: "reload" })}>{say("reload")}</button></Notice>}
      {!sites.length ? <Notice>{say("noSites")}</Notice> : <>
        <details className="team-guide"><summary>{say("roleGuide")}</summary><dl>{roles.map(role => <div key={role}><dt>{say(role)}</dt><dd>{say(hints[role])}</dd></div>)}</dl></details>
        <label className="studio-field team-filter"><span>{say("filter")}</span><input type="search" data-testid="team-filter" value={filter} placeholder={say("filterHint")} onChange={event => setFilter(event.target.value)} /></label>
        {visible.length ? <div className="team-sites">{visible.map(site => <label key={site.id} className="studio-field team-site">
          <span><strong>{site.name}</strong><small>{site.id}</small></span>
          <select data-testid={`team-role-${site.id}`} disabled={busy || locked} value={edits.get(site.id) ?? saved.get(site.id) ?? ""} onChange={event => change(site.id, event.target.value as Role | "")}>
            <option value="">{say("none")}</option>{roles.map(role => <option key={role} value={role}>{say(role)}</option>)}
          </select></label>)}</div> : <Notice><span>{say("noMatches")}</span><button type="button" className="studio-button" onClick={() => setFilter("")}>{say("clear")}</button></Notice>}
        <small className="team-role-hint">{say("roleHint")}</small>
      </>}
    </section>}
    <footer className="studio-footer team-handoff"><a className="studio-text-link" href="/team" target="_blank" rel="noopener noreferrer">{say("handoff")}</a><small>{say("handoffHint")}</small></footer>
    {createOpen && <CreateDialog say={say} busy={busy} issue={createIssue} invalid={() => setCreateIssue("invalid")} submit={add}
      close={() => { if (!pending.current) { if (createIssue === "createUnknown") reload(); else setCreateOpen(false) } }} />}
    {employee && (intent ? <DiscardDialog say={say} name={employee.name} cancel={() => setIntent(null)} discard={() => perform(intent)} />
      : blocker.state === "blocked" && dirty && !busy && <DiscardDialog say={say} name={employee.name} cancel={blocker.reset} discard={blocker.proceed} />)}
  </>
}
