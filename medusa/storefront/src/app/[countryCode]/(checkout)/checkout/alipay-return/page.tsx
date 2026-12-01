"use client"

import { Suspense, useEffect, useState } from "react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { checkoutText } from "@lib/checkout/copy"
import { isLiveTrade, isOrderId } from "@lib/checkout/payment"
import { useShopLanguage } from "@lib/market/context"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

type State = "checking" | "waiting" | "retryLater" | "reference" | "verifyFailed"

function AlipayReturnContent() {
  const router = useRouter()
  const language = useShopLanguage()
  const country = useParams<{ countryCode: string }>().countryCode
  const references = useSearchParams().getAll("out_trade_no")
  const trade = references.length === 1 ? references[0] : null
  const [retry, setRetry] = useState(0)
  const [state, setState] = useState<State>("checking")

  useEffect(() => {
    if (!isLiveTrade(trade)) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let attempts = 0
    const verify = async () => {
      try {
        const response = await fetch("/api/alipay-verify", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ out_trade_no: trade }),
          cache: "no-store", credentials: "same-origin", redirect: "error", referrerPolicy: "no-referrer", signal: controller.signal,
        })
        const data = await response.json()
        if (controller.signal.aborted) return
        if (response.status === 200 && data?.ok === true && isOrderId(data.order_id)) {
          router.replace(`/${country}/order/${data.order_id}/confirmed`)
        } else if (response.status === 202 && data?.pending === true) {
          attempts++
          setState(attempts < 5 ? "waiting" : "retryLater")
          if (attempts < 5) timer = setTimeout(verify, 2500)
        } else {
          setState("verifyFailed")
        }
      } catch {
        if (!controller.signal.aborted) setState("verifyFailed")
      }
    }
    void verify()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [trade, retry, country, router])

  const current = isLiveTrade(trade) ? state : "reference"
  const busy = current === "checking" || current === "waiting"
  const title = current === "checking" ? "verifying" : current === "waiting" || current === "retryLater" ? "pending" : "attention"
  return (
    <div className="content-container py-20 max-w-xl text-center">
      <div className="rounded-2xl border border-shop-border bg-white p-8 small:p-10 shadow-sm flex flex-col items-center gap-5">
        <div aria-hidden="true" className="h-12 w-12 rounded-full bg-[#1677ff]/10 text-[#1677ff] flex items-center justify-center text-xl font-bold">支</div>
        <h1 className="font-shop-heading text-2xl text-grey-90 font-normal">{checkoutText(language, title)}</h1>
        <p role="status" className="text-sm text-grey-60 leading-6">{checkoutText(language, current)}</p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          {current !== "reference" && <button type="button" disabled={busy}
            onClick={() => { setState("checking"); setRetry(previous => previous + 1) }}
            className="rounded-full bg-[#1677ff] text-white px-6 py-2.5 text-sm font-medium hover:bg-[#0958d9] disabled:opacity-50">
            {checkoutText(language, "retry")}
          </button>}
          <LocalizedClientLink href="/checkout?step=payment" className="rounded-full border border-grey-30 text-grey-80 px-6 py-2.5 text-sm font-medium hover:border-grey-90">
            {checkoutText(language, "back")}
          </LocalizedClientLink>
        </div>
      </div>
    </div>
  )
}

export default function AlipayReturnPage() {
  const language = useShopLanguage()
  return (
    <Suspense fallback={<div className="content-container py-20 max-w-xl text-center text-sm text-grey-60">{checkoutText(language, "checking")}</div>}>
      <AlipayReturnContent />
    </Suspense>
  )
}
