import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { languageNames, markets, previewTarget, readyFromFrame } from "./model"
import type { Design, Locale, Market, PreviewTarget, SiteDescriptor } from "./model"
import type { Translate } from "./strings"
import { Dialog, Notice } from "./ui"

type FrameProps = { design: Design; site: SiteDescriptor; locale: Locale; target: PreviewTarget; mobile: boolean; say: Translate }

function PreviewFrame({ design, site, locale, target, mobile, say }: FrameProps) {
  const frame = useRef<HTMLIFrameElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const latest = useRef(design)
  const connected = useRef(false)
  const loads = useRef(0)
  const [waiting, setWaiting] = useState(0)
  const [status, setStatus] = useState<"connecting" | "connected" | "notReady">("connecting")
  const [size, setSize] = useState({ width: 0, height: 0 })
  const send = useCallback(() => {
    frame.current?.contentWindow?.postMessage({ type: "myfy.studio.design", site: site.id, locale, design: latest.current }, target.origin)
  }, [site.id, locale, target.origin])
  useLayoutEffect(() => {
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    function onMessage(event: MessageEvent) {
      if (!readyFromFrame(event, target.origin, frame.current?.contentWindow ?? null, site.id)) return
      connected.current = true
      setStatus("connected")
      send()
    }
    window.addEventListener("message", onMessage)
    return () => { connected.current = false; window.removeEventListener("message", onMessage) }
  }, [send, target.origin, site.id])
  useLayoutEffect(() => { latest.current = design; if (connected.current) send() }, [design, send])
  useEffect(() => {
    const timer = window.setTimeout(() => { if (!connected.current) setStatus("notReady") }, 10000)
    return () => window.clearTimeout(timer)
  }, [waiting])
  const width = mobile ? 390 : 1280
  const scale = size.width ? Math.min(1, size.width / width) : 1
  return <><div className="studio-frame-viewport" ref={viewport}>
    {status !== "connected" && <div className="studio-frame-placeholder">{say(status)}</div>}
    <iframe ref={frame} title={`${site.name} · ${say("preview")} · ${locale}`} src={target.src} referrerPolicy="origin" sandbox="allow-scripts allow-same-origin" allow="camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'"
      aria-hidden={status !== "connected"} tabIndex={status === "connected" ? 0 : -1} onLoad={() => {
        if (++loads.current <= 1) return
        connected.current = false; setStatus("connecting"); setWaiting(attempt => attempt + 1)
      }} style={{ visibility: status === "connected" ? "visible" : "hidden", width, height: size.height ? size.height / scale : 540, transform: `translateX(-50%) scale(${scale})` }} />
  </div><div className={`studio-frame-status${status === "notReady" ? " studio-frame-warning" : ""}`} role="status">{say(status)}</div></>
}

export function Preview({ design, site, locale, valid, say }: { design: Design; site: SiteDescriptor; locale: Locale; valid: boolean; say: Translate }) {
  const [market, setMarket] = useState<Market>("us")
  const [mobile, setMobile] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [retry, setRetry] = useState(0)
  const target = previewTarget(site.storefrontUrl, market, locale, window.location.origin)
  const controls = <div className="studio-preview-controls">
    <label className="studio-field studio-select-field"><span>{say("market")}</span><select value={market} onChange={event => setMarket(event.target.value as Market)}>
      {markets.map(country => <option value={country} key={country}>{new Intl.DisplayNames([locale], { type: "region" }).of(country.toUpperCase())} ({country.toUpperCase()})</option>)}
    </select></label><div className="studio-segment" role="group" aria-label={say("preview")}>
      {[false, true].map(phone => <button key={Number(phone)} type="button" aria-pressed={phone === mobile} onClick={() => setMobile(phone)}>{say(phone ? "mobile" : "desktop")}</button>)}
    </div></div>
  const body = <>{controls}{!target ? <Notice error>{say("previewMissing")}</Notice> : !valid ? <Notice>{say("previewInvalid")}</Notice> : <>
    <PreviewFrame key={`${site.id}:${target.src}:${retry}`} target={target} design={design} site={site} locale={locale} mobile={mobile} say={say} />
    <button type="button" className="studio-button studio-quiet studio-reconnect" onClick={() => setRetry(number => number + 1)}>{say("retry")}</button>
  </>}</>
  return <aside className="studio-preview" aria-label={say("preview")}><div className="studio-row"><h3>{say("preview")} <span className="studio-preview-language" lang={locale}>{languageNames[locale]}</span></h3>
    <button type="button" className="studio-button" onClick={() => setExpanded(true)} disabled={!target || !valid}>{say("expand")}</button></div>
    {expanded ? <Dialog wide title={`${site.name} · ${say("preview")}`} cancel={() => setExpanded(false)}>
      <button type="button" className="studio-button studio-close" autoFocus onClick={() => setExpanded(false)}>{say("close")}</button>{body}
    </Dialog> : body}
  </aside>
}
