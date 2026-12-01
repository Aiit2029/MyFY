import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useBlocker } from "react-router-dom"
import { adminRequest, apiRoot, readSnapshot, ResponseError, verifyWrite } from "./api"
import type { Snapshot } from "./api"
import { DesignFields } from "./design-fields"
import { designIssue, equalDesign, languageNames, remember, savedPreference, template } from "./model"
import type { Command, Design, Locale, SiteDescriptor } from "./model"
import { Preview } from "./preview"
import type { TextKey, Translate } from "./strings"
import { Confirm, Dialog, LanguageField, Notice, ReadFailure, useRead } from "./ui"

type Props = { site: SiteDescriptor; say: Translate }

export function EditorPanel(props: Props) {
  const decode = useCallback((raw: unknown) => readSnapshot(raw, props.site.id), [props.site.id])
  const read = useRead(`${apiRoot}/${props.site.id}`, decode)
  if (read.error) return <ReadFailure error={read.error} retry={read.retry} say={props.say} />
  if (!read.value) return <Notice>{props.say("loading")}</Notice>
  return <Editor {...props} initial={read.value} reload={read.retry} />
}

function Editor({ site, say, initial, reload }: Props & { initial: Snapshot; reload: () => void }) {
  const [snapshot, setSnapshot] = useState(initial)
  const baseline = useMemo(() => snapshot.draft ?? snapshot.published ?? template(site.id), [snapshot, site.id])
  const [design, setDesign] = useState<Design>(baseline)
  const [locale, setLocale] = useState<Locale>(() => { const saved = savedPreference(`content-${site.id}`); return saved === "de" || saved === "zh" ? saved : "en" })
  const [panel, setPanel] = useState<"editing" | "viewPreview">("editing")
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const [lock, setLock] = useState<"conflict" | "unconfirmed" | null>(null)
  const [notice, setNotice] = useState<{ key: TextKey; error?: boolean; field?: string } | null>(null)
  const [confirm, setConfirm] = useState<"publish" | "rollback" | "reload" | null>(null)
  const dirty = !equalDesign(baseline, design)
  const issue = useMemo(() => designIssue(design, site.id), [design, site.id])
  const canSave = !busy && !lock && !issue && (!snapshot.draft || dirty)
  const canPublish = !busy && !lock && !dirty && !!snapshot.draft && !equalDesign(snapshot.draft, snapshot.published)
  const canRestore = !busy && !lock && !dirty && snapshot.canRollback
  const blocker = useBlocker(({ currentLocation, nextLocation }) => (dirty || !!pending.current) && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search))
  useEffect(() => {
    if (!dirty && !busy) return
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = "" }
    window.addEventListener("beforeunload", beforeUnload)
    return () => window.removeEventListener("beforeunload", beforeUnload)
  }, [dirty, busy])
  useLayoutEffect(() => () => pending.current?.abort(), [])

  async function write(action: Command["action"]) {
    if (pending.current || (action === "save" && !canSave) || (action === "publish" && !canPublish) || (action === "rollback" && !canRestore)) return
    const request = new AbortController()
    pending.current = request
    setBusy(true); setConfirm(null); setNotice(null)
    const revision = snapshot.revision, timeout = AbortSignal.timeout(30000)
    const command: Command = action === "save" ? { action, revision, design } : { action, revision }
    try {
      const raw = await adminRequest(`${apiRoot}/${site.id}`, AbortSignal.any([request.signal, timeout]), command)
      if (request.signal.aborted) return
      const next = readSnapshot(raw, site.id)
      verifyWrite(snapshot, next, command)
      setSnapshot(next); setDesign(next.draft ?? next.published ?? template(site.id))
      setNotice({ key: action === "save" ? "saved" : action === "publish" ? "hasPublished" : "restored" })
    } catch (error) {
      if (request.signal.aborted) return
      const status = error instanceof ResponseError ? error.status : 0
      if (status === 409) setLock("conflict")
      else if (status === 400 || status === 422) setNotice({ key: "rejectedChange", error: true, field: (error as ResponseError).field })
      else if (status === 401 || status === 403) setNotice({ key: "auth", error: true })
      else setLock("unconfirmed")
    } finally {
      if (!request.signal.aborted) { pending.current = null; setBusy(false) }
    }
  }

  const update = (next: Design) => { if (!pending.current) { setDesign(next); setNotice(null) } }
  return <section className="studio-editor" aria-label={`${site.name} · ${say("editor")}`}>
    <div className="studio-editor-header"><LanguageField value={locale} onChange={value => { setLocale(value); remember(`content-${site.id}`, value) }} label={say("contentLanguage")} />
      <p className="studio-meta" role="status">{say(dirty ? "unsaved" : snapshot.draft ? "savedDraft" : "noSavedDraft")}</p>
      <div className="studio-actions"><button className="studio-button" type="button" disabled={!canSave} onClick={() => void write("save")}>{say("save")}</button>
        <button className="studio-button studio-primary" type="button" disabled={!canPublish} title={!canPublish ? say("saveFirst") : undefined} onClick={() => setConfirm("publish")}>{say("publish")}</button>
      </div></div>
    {busy && <Notice>{say("busy")}</Notice>}
    {lock && <Notice error><span>{say(lock)}</span><button type="button" className="studio-button" onClick={() => dirty ? setConfirm("reload") : reload()}>{say("reload")}</button></Notice>}
    {notice && <Notice error={notice.error}><span>{say(notice.key, { site: site.name })}{notice.field && <> <code>{notice.field}</code></>}</span></Notice>}
    {issue && <Notice error>{say("fixField", { field: say(issue.field), detail: `${issue.index === undefined ? "" : ` #${issue.index + 1}`}${issue.locale ? ` (${languageNames[issue.locale]})` : ""}` })}</Notice>}
    <div className="studio-panel-toggle studio-segment" role="group" aria-label={say("design")}>{(["editing", "viewPreview"] as const).map(value => <button type="button" key={value} aria-pressed={panel === value} onClick={() => setPanel(value)}>{say(value)}</button>)}</div>
    <div className="studio-editor-grid" data-panel={panel}><div className="studio-edit-column">
      <DesignFields design={design} update={update} site={site.id} locale={locale} say={say} disabled={busy} issue={issue} />
      <details className="studio-field-group studio-history"><summary>{say("history")}</summary><p>{say("revision", { revision: snapshot.revision })} · {say(snapshot.published ? "liveCustom" : "liveDefault")}</p><button type="button" className="studio-button" disabled={!canRestore} onClick={() => setConfirm("rollback")}>{say("rollback")}</button></details>
    </div><Preview design={design} site={site} locale={locale} valid={!issue} say={say} /></div>
    {confirm === "reload" && <Confirm title={say("discardTitle", { site: site.name })} message={say("discardNote")} action={say("discard")} say={say} cancel={() => setConfirm(null)} confirm={reload} />}
    {(confirm === "publish" || confirm === "rollback") && <Confirm title={say(confirm === "publish" ? "confirmPublish" : "confirmRestore", { site: site.name })} message={say(confirm === "publish" ? "publishNote" : "restoreNote", { revision: snapshot.revision })} action={say(confirm)} say={say} cancel={() => setConfirm(null)} confirm={() => void write(confirm)} />}
    {blocker.state === "blocked" && (busy ? <Dialog title={say("busy")} cancel={blocker.reset}><button type="button" className="studio-button" autoFocus onClick={blocker.reset}>{say("cancel")}</button></Dialog>
      : dirty ? <Confirm title={say("discardTitle", { site: site.name })} message={say("discardNote")} action={say("discard")} say={say} cancel={blocker.reset} confirm={blocker.proceed} />
      : <ClearPendingNavigation reset={blocker.reset} />)}
  </section>
}

function ClearPendingNavigation({ reset }: { reset: () => void }) {
  useEffect(() => { reset() }, [reset])
  return null
}
