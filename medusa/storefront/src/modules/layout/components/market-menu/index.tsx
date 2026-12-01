"use client"
import { useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { setShopLanguage } from "@lib/data/locale-actions"
import { updateRegion } from "@lib/data/cart"
import { label } from "@lib/market/labels"
import { useShopLanguage } from "@lib/market/context"
import { languages, languageTags, isLanguage, safeMarketPath } from "@lib/market/preferences"

export default function MarketMenu({ choices, close }: { choices: {country:string;currency:string}[]; close: () => void }) {
  const router = useRouter(), language = useShopLanguage(), params = useParams()
  const current = String(params.countryCode || "us")
  const [nextLang, setLang] = useState(language), [country, setCountry] = useState(current)
  const [busy, setBusy] = useState(false), [error, setError] = useState(false)
  const names = new Intl.DisplayNames([languageTags[language]], {type:"region"})
  return <form className="grid gap-3 text-sm" onSubmit={async event => {
    event.preventDefault(); if(busy) return; setError(false); setBusy(true)
    try {
      if(nextLang !== language || country !== current) await setShopLanguage(nextLang)
      if(country !== current) {
        const tail = safeMarketPath(window.location.pathname + window.location.search, current)
        await updateRegion(country, tail)
      } else { router.refresh(); close() }
    } catch (err) { if ((err as {digest?:string})?.digest?.startsWith("NEXT_REDIRECT")) throw err; setError(true) }
    finally { setBusy(false) }
  }}>
    <label className="grid gap-1">{label(language,"Language")}<select className="border rounded px-2 py-2 bg-white text-black" data-testid="shop-language" value={nextLang} onChange={event=>{if(isLanguage(event.target.value))setLang(event.target.value)}}>{Object.entries(languages).map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>
    <label className="grid gap-1">{label(language,"Delivery market / currency")}<select className="border rounded px-2 py-2 bg-white text-black" data-testid="shop-market" value={country} onChange={event=>setCountry(event.target.value)}>{choices.map(choice=><option key={choice.country} value={choice.country}>{names.of(choice.country.toUpperCase())} · {choice.currency}</option>)}{["us","cn","de"].filter(code=>!choices.some(choice=>choice.country===code)).map(code=><option key={code} value={code} disabled>{names.of(code.toUpperCase())} · {label(language,"Unavailable")}</option>)}</select></label>
    <button type="submit" disabled={busy || (country===current && nextLang===language)} className="border rounded px-3 py-2 disabled:opacity-60" data-testid="apply-shop-market">{busy ? "…" : label(language,"Apply")}</button>
    {error && <p role="alert">{label(language,"Update failed. Please try again.")}</p>}
  </form>
}
