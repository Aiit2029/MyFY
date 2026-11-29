"use client"

import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect, useRef, useState } from "react"

function AlipayReturnContent() {
  const router = useRouter()
  const params = useParams()
  const searchParams = useSearchParams()
  const countryCode = typeof params?.countryCode === "string" ? params.countryCode : "us"

  const [status, setStatus] = useState<"verifying" | "pending" | "error">("verifying")
  const [message, setMessage] = useState("Verifying Alipay RSA2 signature and confirming payment…")
  const [tradeNo, setTradeNo] = useState<string | null>(null)
  const attemptsRef = useRef(0)

  const runVerification = async () => {
    setStatus("verifying")
    const queryObj: Record<string, string> = {}
    searchParams.forEach((value, key) => {
      queryObj[key] = value
    })

    let storedCartId: string | undefined
    let storedOutTradeNo: string | undefined
    try {
      const saved = window.sessionStorage.getItem("myfy_pending_alipay")
      if (saved) {
        const parsed = JSON.parse(saved) as { cart_id?: string; out_trade_no?: string }
        storedCartId = parsed.cart_id
        storedOutTradeNo = parsed.out_trade_no
      }
    } catch {}

    const cartId = queryObj.cart_id || storedCartId
    const outTradeNo = queryObj.out_trade_no || storedOutTradeNo

    if (!outTradeNo) {
      setStatus("error")
      setMessage("Missing Alipay transaction reference (out_trade_no). Please check your cart or order history.")
      return
    }

    try {
      const res = await fetch("/api/alipay-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cart_id: cartId,
          out_trade_no: outTradeNo,
          params: queryObj,
        }),
      })
      const data = (await res.json()) as {
        ok?: boolean
        pending?: boolean
        order_id?: string
        trade_no?: string
        message?: string
      }

      if (data.trade_no) setTradeNo(data.trade_no)

      if (res.ok && data.ok && data.order_id) {
        try {
          window.sessionStorage.removeItem("myfy_pending_alipay")
        } catch {}
        router.replace(`/${countryCode}/order/${data.order_id}/confirmed`)
        return
      }

      if (res.status === 202 || data.pending) {
        attemptsRef.current += 1
        if (attemptsRef.current <= 4) {
          setStatus("pending")
          setMessage("Waiting for Alipay settlement confirmation… retrying automatically.")
          setTimeout(() => void runVerification(), 2500)
          return
        }
        setStatus("pending")
        setMessage(
          data.message ||
            "Alipay has not confirmed payment yet. If you just completed payment, click Re-check Payment Status below."
        )
        return
      }

      setStatus("error")
      setMessage(data.message || "Unable to verify Alipay payment. Please contact support@forlz.com.")
    } catch {
      setStatus("error")
      setMessage("Network error while verifying payment. Click Retry below.")
    }
  }

  useEffect(() => {
    void runVerification()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="content-container py-20 max-w-xl text-center">
      <div className="rounded-2xl border border-shop-border bg-white p-8 small:p-10 shadow-sm flex flex-col items-center gap-5">
        <div className="h-12 w-12 rounded-full bg-[#1677ff]/10 text-[#1677ff] flex items-center justify-center text-xl font-bold">
          支
        </div>
        <h1 className="font-shop-heading text-2xl text-grey-90 font-normal">
          {status === "verifying"
            ? "Confirming Your Alipay Payment"
            : status === "pending"
              ? "Awaiting Alipay Confirmation"
              : "Payment Verification Attention Needed"}
        </h1>
        <p className="text-sm text-grey-60 leading-6">{message}</p>
        {tradeNo && (
          <p className="text-xs text-grey-50 font-mono bg-grey-5 px-3 py-1.5 rounded-lg">
            Alipay Trade No: {tradeNo}
          </p>
        )}

        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => {
              attemptsRef.current = 0
              void runVerification()
            }}
            className="rounded-full bg-[#1677ff] text-white px-6 py-2.5 text-sm font-medium hover:bg-[#0958d9] transition"
          >
            Re-check Payment Status
          </button>
          <LocalizedClientLink
            href="/checkout?step=review"
            className="rounded-full border border-grey-30 text-grey-80 px-6 py-2.5 text-sm font-medium hover:border-grey-90 transition"
          >
            Return to Checkout
          </LocalizedClientLink>
        </div>
      </div>
    </div>
  )
}

export default function AlipayReturnPage() {
  return (
    <Suspense
      fallback={
        <div className="content-container py-20 max-w-xl text-center text-sm text-grey-60">
          Confirming Alipay payment…
        </div>
      }
    >
      <AlipayReturnContent />
    </Suspense>
  )
}
