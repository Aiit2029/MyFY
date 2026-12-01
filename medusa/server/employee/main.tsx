import React, { useCallback, useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { decodeItem, decodePage, decodeSites, entry, language, route, sections } from "./model"
import type { Kind, Locale, Page, Site } from "./model"
import { dictionaries, type Word } from "./strings"
import "./style.css"

type Say = (key: Word) => string
class HttpError extends Error { constructor(readonly status: number) { super(String(status)) } }
async function request(path: string, method = "GET", body?: unknown, signal?: AbortSignal) {
  const result = await fetch(`/team-api/${path}`, { method, signal, credentials: "same-origin", cache: "no-store", redirect: "error", headers: body === undefined ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
  if (!result.ok) throw new HttpError(result.status)
  return result.json()
}
const statusOf = (err: unknown) => err instanceof HttpError ? err.status : 0
const roleName = (site: Site): Word => site.role === "orders" ? "ordersRole" : site.role
const roleHint = (site: Site): Word => site.role === "orders" ? "ordersHint" : site.role === "viewer" ? "viewerHint" : "catalogHint"
const errorWord = (code: number): Word => code === 429 ? "limit" : code === 409 ? "conflict" : code === 400 || code === 422 ? "invalid" : code === 403 ? "denied" : "error"
const statusKey: Record<string, Word | undefined> = { draft: "draftStatus", published: "published", pending: "pending", completed:"completed", canceled:"canceled", archived:"archived", proposed:"proposed", rejected:"rejected", requires_action:"requires_action" }
const statusName = (value:string,say:Say)=> Object.prototype.hasOwnProperty.call(statusKey,value) ? say(statusKey[value]!) : value
const itemTitle = (kind:Kind,title:string,say:Say)=>kind==="orders" && /^(?:Order )?#?\d+$/i.test(title) ? `${say("orderNumber")} #${title.replace(/\D/g,"")}` : title

function Login({ say, onLogin }: {say: Say; onLogin: () => void}) {
  const [issue,setIssue] = useState<Word | null>(null), [busy,setBusy] = useState(false)
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return
    const form = event.currentTarget, fields = new FormData(form); setIssue(null); setBusy(true)
    try { await request("session", "POST", { email: fields.get("email"), password: fields.get("password") }); form.reset(); onLogin() }
    catch (error) { setIssue(statusOf(error) === 401 ? "credentials" : errorWord(statusOf(error))); const input = form.elements.namedItem("password") as HTMLInputElement; input.value=""; input.focus() }
    finally {setBusy(false)}
  }
  return <section className="login"><h1>{say("login")}</h1><p>{say("loginHint")}</p><form onSubmit={submit}>
    <label>{say("email")}<input autoComplete="username" type="email" name="email" required maxLength={254} /></label>
    <label>{say("password")}<input autoComplete="current-password" type="password" name="password" required maxLength={256}/></label>
    {issue && <p role="alert">{say(issue)}</p>}<button className="primary" disabled={busy}>{say(busy ? "wait" : "signIn")}</button></form></section>
}
function SiteList({ sites, say }: { sites: Site[]; say: Say }) {
  const [filter,setFilter] = useState("")
  const visible = sites.filter(site => site.name.toLowerCase().includes(filter.toLowerCase().trim()))
  return <><header className="heading"><h1>{say("mySites")}</h1><p>{say(sites.length ? "choose" : "none")}</p></header>
    {sites.length > 8 && <label className="filter">{say("find")}<input type="search" value={filter} onChange={event=>setFilter(event.target.value)} /></label>}
    {sites.length>0 && <ul className="sites">{visible.map(site=><li key={site.id}><a href={route(site)}><div><h2>{site.name}</h2><p>{say(roleName(site))} · {say(roleHint(site))}</p></div><span className="open">{say("enter")} <span aria-hidden="true">→</span></span></a></li>)}</ul>}{sites.length>0 && !visible.length && <p>{say("noMatch")}</p>}</>
}
function SiteScreen({ site, kind, locale, say, accessChanged }: {site: Site; kind: Kind; locale: Locale; say: Say; accessChanged: () => void}) {
  const [offset,setOffset] = useState(0), [serial,setSerial] = useState(0), [result,setResult] = useState<Page | null>(null), [issue,setIssue] = useState<Word | null>(null)
  const [editing,setEditing] = useState(false), [busy,setBusy] = useState(false), [message,setMessage] = useState<Word | null>(null)
  const [picked,setPicked] = useState<string | null>(null), [detail,setDetail] = useState<ReturnType<typeof decodeItem> | null>(null), [detailError,setDetailError]=useState(false)
  const base = `sites/${encodeURIComponent(site.id)}/${kind}`
  useEffect(()=>{const ctrl=new AbortController();setDetail(null);setDetailError(false);if(picked)request(`${base}/${encodeURIComponent(picked)}`,"GET",undefined,ctrl.signal).then(raw=>decodeItem(raw,picked)).then(item=>{if(!ctrl.signal.aborted)setDetail(item)}).catch((error:unknown)=>{if(ctrl.signal.aborted)return;if([401,403,404].includes(statusOf(error)))accessChanged();else setDetailError(true)});return ()=>ctrl.abort()},[base,picked,accessChanged])
  useEffect(()=>{
    const controller = new AbortController(); setResult(null); setIssue(null); setPicked(null); setDetail(null)
    request(`${base}?offset=${offset}&limit=20`, "GET", undefined, controller.signal).then(raw=>decodePage(raw,offset)).then(page=>{if (!controller.signal.aborted) setResult(page)}).catch((error:unknown)=>{ if (controller.signal.aborted) return; if ([401,403,404].includes(statusOf(error))) accessChanged(); else setIssue("error") })
    return ()=>controller.abort()
  },[base,offset,serial,accessChanged])
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return
    const title = String(new FormData(event.currentTarget).get("title") ?? "").trim(); if (!title) {setMessage("invalid");return}
    setBusy(true); setMessage(null)
    try { const response = await request(base, "POST", {title}); if (!response || typeof response.id !== "string") throw Error("Invalid response"); setEditing(false); setMessage("created"); setOffset(0); setSerial(value=>value+1) }
    catch (error) { if ([401,403,404].includes(statusOf(error))) accessChanged(); else setMessage(errorWord(statusOf(error))) }
    finally {setBusy(false)}
  }
  return <><a className="back" href="#">← {say("back")}</a><header className="heading"><h1>{site.name}</h1><p>{say(roleName(site))} · {say(roleHint(site))}</p></header>
    <nav className="tabs" aria-label={site.name}>{sections(site.role).map(value=><a key={value} href={route(site,value)} aria-current={kind===value?"page":undefined}>{say(value)}</a>)}</nav>
    <section className="panel"><div className="panel-title"><h2>{say(kind)}</h2><div>{site.role==="catalog" && kind==="products" && !editing && <button className="primary" onClick={()=>{setEditing(true);setMessage(null)}}>{say("draft")}</button>}<button type="button" onClick={()=>setSerial(value=>value+1)}>{say("refresh")}</button></div></div>
      {editing && <form className="draft-form" onSubmit={submit}><label>{say("draftTitle")}<input name="title" type="text" autoFocus required maxLength={120}/></label><p>{say("draftHint")}</p><div><button className="primary" disabled={busy}>{say(busy?"wait":"draft")}</button><button type="button" disabled={busy} onClick={()=>{setEditing(false);setMessage(null)}}>{say("cancel")}</button></div></form>}
      {message && <p role={message === "created"?"status":"alert"}>{say(message)}</p>}
      {issue ? <p role="alert">{say(issue)}</p> : !result ? <p role="status">{say("loading")}</p> : <>
      {result.rows.length>0 ? <table><thead><tr><th>{say("title")}</th><th>{say("status")}</th></tr></thead><tbody>{result.rows.map(row=><tr key={row.id}><td><button className="record-link" aria-expanded={picked===row.id} onClick={()=>setPicked(picked===row.id?null:row.id)}>{itemTitle(kind,row.title,say)}</button></td><td>{statusName(row.status,say)}</td></tr>)}</tbody></table> : <p>{say("empty")}</p>}
      {picked && <div className="record-detail" aria-live="polite">{detail ? <><h3>{itemTitle(kind,detail.title,say)}</h3><p>{statusName(detail.status,say)} · <time dateTime={detail.created_at}>{new Intl.DateTimeFormat(locale,{dateStyle:"medium"}).format(new Date(detail.created_at))}</time></p></> : <p>{say(detailError?"error":"loading")}</p>}<button onClick={()=>setPicked(null)}>{say("close")}</button></div>}
      {(offset>0 || result.count>20) && <div className="pagination"><button disabled={!offset} onClick={()=>setOffset(Math.max(0,offset-20))}>{say("previous")}</button><span>{result.rows.length?offset+1:0}–{result.rows.length?offset+result.rows.length:0} / {result.count}</span><button disabled={offset+20>=result.count} onClick={()=>setOffset(offset+20)}>{say("next")}</button></div>}</>}
    </section></>
}
function Workspace() {
  const [locale,setLocale] = useState<Locale>(()=>{try{return language(localStorage.getItem("myfy-team-language"),navigator.language)}catch{return language(null,navigator.language)}})
  const say: Say = key=>dictionaries[locale][key]
  const [sites,setSites] = useState<Site[]>([]), [state,setState] = useState<"loading"|"anonymous"|"ready"|"failed"|"logoutFailed">("loading"), [hash,setHash] = useState(location.hash), [notice,setNotice] = useState<Word | null>(null)
  const seq=useRef(0), signingOut=useRef(false), logoutInFlight=useRef(false)
  const clearRoute=useCallback(()=>{ history.replaceState(null,"",location.pathname); setHash("") },[])
  const refresh = useCallback(async (blocking=false)=>{
    if (signingOut.current) return
    const id=++seq.current; if(blocking){setSites([]);setState("loading")}
    try {const found=decodeSites(await request("sites"));if(id!==seq.current)return;setSites(found);setState("ready");if(location.hash && location.hash!=="#" && !entry(found,location.hash)){clearRoute();setNotice("changed")}}
    catch(error){if(id!==seq.current)return;setSites([]);setState(statusOf(error)===401?"anonymous":"failed");if(statusOf(error)===401)clearRoute()}
  },[clearRoute])
  const accessChanged=useCallback(()=>{clearRoute();setNotice("changed");void refresh(true)},[clearRoute,refresh])
  useEffect(()=>{ void refresh(true); const onHash=()=>{setHash(location.hash);setNotice(null)}, onReturn=()=>{if(document.visibilityState==="visible")void refresh()}; window.addEventListener("hashchange",onHash); document.addEventListener("visibilitychange",onReturn);window.addEventListener("pageshow",onReturn); const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void refresh()},30000); return ()=>{++seq.current;window.removeEventListener("hashchange",onHash);document.removeEventListener("visibilitychange",onReturn);window.removeEventListener("pageshow",onReturn);clearInterval(timer)} },[refresh])
  useEffect(()=>{document.documentElement.lang=locale;document.title=`${dictionaries[locale].brand} · MyFY`; try{localStorage.setItem("myfy-team-language",locale)}catch{}},[locale])
  async function logout(){
    if(logoutInFlight.current)return
    signingOut.current=true;logoutInFlight.current=true;++seq.current;setSites([]);setNotice(null);setState("loading");clearRoute()
    try { await request("session","DELETE",{}); signingOut.current=false;setState("anonymous") }
    catch(error){if(statusOf(error)===401){signingOut.current=false;setState("anonymous")}else setState("logoutFailed")}
    finally {logoutInFlight.current=false}
  }
  const selected=entry(sites,hash)
  return <><header className="bar"><div><b>MyFY</b><span className="bar-title">{say("brand")}</span></div><div><select aria-label={say("language")} value={locale} onChange={event=>setLocale(event.target.value as Locale)}><option value="zh">中文</option><option value="en">English</option><option value="de">Deutsch</option></select>{state==="ready" && <button onClick={()=>void logout()}>{say("signOut")}</button>}</div></header>
    <main>{notice && <p className="notice" role="status">{say(notice)}</p>}{state==="loading" ? <p role="status">{say("loading")}</p>:state==="logoutFailed"?<div role="alert"><p>{say("signOutFail")}</p><button onClick={()=>void logout()}>{say("retry")}</button></div>:state==="failed"?<div role="alert"><p>{say("error")}</p><button onClick={()=>void refresh(true)}>{say("retry")}</button></div>:state==="anonymous" ? <Login say={say} onLogin={()=>{clearRoute();setNotice(null);void refresh(true)}}/> : selected ? <SiteScreen key={`${selected.site.id}:${selected.site.role}:${selected.kind}`} {...selected} locale={locale} say={say} accessChanged={accessChanged}/> : <SiteList sites={sites} say={say}/>}</main></>
}
createRoot(document.getElementById("team-root")!).render(<Workspace />)
