import { useCallback, useState } from "react"
import { Link } from "react-router-dom"
import { commercePath, nativeListPath, pageSize, readCommerce } from "./commerce"
import type { Kind } from "./commerce"
import type { Locale, SiteDescriptor } from "./model"
import { ProductDraft } from "./product-draft"
import { statusText } from "./strings"
import type { Translate } from "./strings"
import { Notice, ReadFailure, useRead } from "./ui"

export function CommercePanel({ site, channel, kind, locale, say }: { site: SiteDescriptor; channel: string; kind: Kind; locale: Locale; say: Translate }) {
  const [input, setInput] = useState("")
  const [query, setQuery] = useState("")
  const [offset, setOffset] = useState(0)
  const decode = useCallback((value: unknown) => readCommerce(value, kind, channel), [kind, channel])
  const { value, error, retry } = useRead(commercePath(kind, channel, query, offset), decode)
  const products = kind === "products"
  const search = (text: string) => { setInput(text); setQuery(text.trim()); setOffset(0) }
  return <section className="studio-panel studio-commerce" aria-label={`${site.name} · ${say(kind)}`}>
    <div className="studio-row studio-section-head"><div><h2>{say(kind)}</h2><p>{say(products ? "sharedNote" : "orderScope")}</p></div>
      <div className="studio-actions">{products && <ProductDraft site={site} say={say} onSearch={text => { search(text); retry() }} />}
        <Link className="studio-button" to={nativeListPath(kind, channel, query)}>{say("openNative")}</Link></div>
    </div>
    {products && <small>{say("nativeCreation")}</small>}
    <form className="studio-search" onSubmit={event => { event.preventDefault(); search(input) }}>
      <label className="studio-field"><span>{say(products ? "searchProducts" : "searchOrders")}</span>
        <input type="search" value={input} maxLength={200} onChange={event => setInput(event.target.value)} /></label>
      <button className="studio-button" type="submit">{say("search")}</button>
      {(query || input) && <button className="studio-button studio-quiet" type="button" onClick={() => search("")}>{say("clear")}</button>}
    </form>
    {error ? <ReadFailure error={error} say={say} retry={retry} /> : !value ? <Notice>{say("loading")}</Notice> : <>
      {value.rows.length === 0 ? <Notice>{say(offset > 0 ? "noPage" : query ? "noMatches" : products ? "noProducts" : "noOrders")}</Notice> : <div className="studio-table-wrap" role="region" aria-label={`${site.name} · ${say(kind)}`} tabIndex={0}><table data-kind={kind}>
        <thead><tr><th scope="col">{say(products ? "product" : "order")}</th><th scope="col">{say("status")}</th>
          <th scope="col">{say(products ? "channels" : "date")}</th>{!products && <th scope="col">{say("total")}</th>}</tr></thead>
        <tbody>{value.rows.map(row => <tr key={row.id}>
          <td><Link to={`/${kind}/${encodeURIComponent(row.id)}`} className="studio-text-link">{row.title}</Link>{row.secondary && <small>{row.secondary}</small>}</td>
          <td>{statusText(row.status, say)}</td><td>{products ? <span className={row.shared ? "studio-badge" : undefined}>{say(row.shared ? "shared" : "exclusive")}</span> : row.date ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(row.date)) : "—"}</td>
          {!products && <td>{row.total !== undefined && row.currency ? new Intl.NumberFormat(locale, { style: "currency", currency: row.currency, currencyDisplay: "code" }).format(row.total) : "—"}</td>}
        </tr>)}</tbody></table></div>}
      {(value.count > 0 || offset > 0) && <div className="studio-row studio-pagination"><span>{value.rows.length > 0 && say("range", { start: offset + 1, end: offset + value.rows.length, count: value.count })}</span><div className="studio-actions">
        <button type="button" className="studio-button" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - pageSize))}>{say("previous")}</button>
        <button type="button" className="studio-button" disabled={offset + pageSize >= value.count} onClick={() => setOffset(offset + pageSize)}>{say("next")}</button>
      </div></div>}
    </>}
    <small>{say("nativeScope")}</small>
  </section>
}
