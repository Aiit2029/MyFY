import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useBlocker, useNavigate } from "react-router-dom"
import { createSiteProduct, productTitle, productTitleLimit, ResponseError } from "./api"
import type { SiteDescriptor } from "./model"
import type { TextKey, Translate } from "./strings"
import { Dialog, Notice } from "./ui"

export function ProductDraft({ site, say, onSearch }: { site: SiteDescriptor; say: Translate; onSearch: (title: string) => void }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState("")
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<TextKey | null>(null)
  const pending = useRef<AbortController | null>(null)
  const normalized = productTitle(title)
  const uncertain = failure === "createUnknown"
  const blocker = useBlocker(({ currentLocation, nextLocation }) => !!pending.current && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search))
  useEffect(() => { if (blocker.state === "blocked") blocker.reset() }, [blocker])
  useLayoutEffect(() => () => { pending.current?.abort() }, [])
  useEffect(() => {
    if (!busy) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = "" }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [busy])
  const cancel = () => { if (!pending.current) setOpen(false) }
  async function submit() {
    if (pending.current || busy || !normalized || uncertain) return
    const request = new AbortController()
    pending.current = request; setBusy(true); setFailure(null)
    try {
      const id = await createSiteProduct(site.id, normalized, AbortSignal.any([request.signal, AbortSignal.timeout(30000)]))
      if (request.signal.aborted) return
      pending.current = null
      void navigate(`/products/${encodeURIComponent(id)}`)
    } catch (error) {
      if (request.signal.aborted) return
      const status = error instanceof ResponseError ? error.status : 0
      setFailure(status === 400 ? "titleRejected" : status === 401 || status === 403 ? "auth" : status === 409 ? "productDuplicate" : "createUnknown")
    } finally {
      if (!request.signal.aborted) { pending.current = null; setBusy(false) }
    }
  }
  return <><button className="studio-button studio-primary" type="button" onClick={() => { setTitle(""); setFailure(null); setOpen(true) }}>{say("createProduct")}</button>
    {open && <Dialog title={say("createFor", { site: site.name })} cancel={cancel}><form onSubmit={event => { event.preventDefault(); void submit() }}>
      <p>{say("createNote", { site: site.name })}</p>
      <label className="studio-field studio-product-title"><span>{say("productTitle")}</span><input value={title} autoFocus required maxLength={productTitleLimit} disabled={busy || uncertain} aria-invalid={!!title && !normalized} onChange={event => { setTitle(event.target.value); setFailure(null) }} /></label>
      {busy && <Notice>{say("busy")}</Notice>}
      {failure && <Notice error>{say(failure, { site: site.name, title: normalized ?? title })}</Notice>}
      {!failure && !!title && !normalized && <small>{say("titleRejected")}</small>}
      <div className="studio-actions"><button className="studio-button" type="button" disabled={busy} onClick={cancel}>{say("cancel")}</button>
        {uncertain ? <button className="studio-button studio-primary" type="button" onClick={() => { onSearch(normalized ?? title); setOpen(false) }}>{say("checkDraft")}</button>
        : <button className="studio-button studio-primary" type="submit" disabled={!normalized || busy}>{say("createDraft")}</button>}
      </div></form></Dialog>}
  </>
}
