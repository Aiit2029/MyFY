"use client"

import Link from "next/link"
import { useParams, usePathname } from "next/navigation"
import React, { useState } from "react"

interface Citation {
  title: string
  url_path: string
  rrf_score: number
  snippet: string
}

interface ProductCard {
  product_id: string
  title: string
  handle: string
  thumbnail: string | null
  variant_id: string
  variant_title: string
  price: number | null
  currency_code: string
  product_url: string
  buy_url: string
}

interface Message {
  role: "user" | "assistant"
  content: string
  citations?: Citation[]
  product_cards?: ProductCard[]
  guardrail_blocked?: boolean
}

const QUICK_PROMPTS = [
  "预算 200 美元内推荐一款北欧餐厅吊灯",
  "运费、24小时取消和两年质保怎么算？",
  "支持支付宝付款吗？电压支持国内/美国吗？",
  "查看我的订单状态",
]

/** Safe pure-React inline markdown renderer (bold + safe internal links, zero innerHTML) */
function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  const pattern = /(\*\*[^*]+\*\*|\[[^\]]+\]\((\/[^)\s]*)\))/g
  let last = 0
  let match: RegExpExecArray | null
  let key = 0
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push(text.slice(last, match.index))
    }
    const token = match[0]
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`b-${key++}`} className="font-semibold text-zinc-900">
          {token.slice(2, -2)}
        </strong>
      )
    } else {
      const m = /^\[([^\]]+)\]\((\/[^)\s]*)\)$/.exec(token)
      if (m) {
        nodes.push(
          <a
            key={`a-${key++}`}
            href={m[2]}
            className="underline text-[#1677ff] hover:text-[#0958d9] font-medium"
          >
            {m[1]}
          </a>
        )
      } else {
        nodes.push(token)
      }
    }
    last = pattern.lastIndex
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

function renderFormattedReply(content: string): React.ReactNode {
  const lines = content.split(/\r?\n/)
  return (
    <div className="space-y-1.5 leading-relaxed">
      {lines.map((raw, idx) => {
        const line = raw.trim()
        if (!line) return <div key={idx} className="h-1" />
        if (line.startsWith("### ")) {
          return (
            <p key={idx} className="font-semibold text-zinc-900 text-xs pt-1">
              {renderInline(line.slice(4))}
            </p>
          )
        }
        if (line.startsWith("## ")) {
          return (
            <p key={idx} className="font-semibold text-zinc-900 text-[13px] pt-1">
              {renderInline(line.slice(3))}
            </p>
          )
        }
        if (line.startsWith("- ") || line.startsWith("• ")) {
          return (
            <div key={idx} className="flex gap-1.5 pl-1">
              <span className="text-zinc-400">•</span>
              <span className="flex-1">{renderInline(line.slice(2))}</span>
            </div>
          )
        }
        return <p key={idx}>{renderInline(line)}</p>
      })}
    </div>
  )
}

export default function AiShoppingAssistant() {
  const params = useParams()
  const pathname = usePathname()
  const countryCode = typeof params?.countryCode === "string" ? params.countryCode : "us"
  // P1-9: Lift FAB above the mobile sticky Buy Bar on product detail pages so zero pixels overlap
  const isProductPage = Boolean(pathname && pathname.includes("/products/"))

  const [open, setOpen] = useState(false)
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content:
        "你好！我是 **Forlz North 照明导购顾问**。可以为你按预算与空间推荐灯具、说明配送/退换与两年质保政策，或查询你的订单状态。",
    },
  ])

  const sendMessage = async (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || loading) return
    const nextHistory = [...messages, { role: "user" as const, content: trimmed }]
    setMessages(nextHistory)
    setInput("")
    setLoading(true)

    try {
      const res = await fetch("/api/ai-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: trimmed,
          country_code: countryCode,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: data.message || "请求失败，请稍后重试。" },
        ])
      } else {
        // P1-8: Deduplicate citations by url_path so duplicate chunks never repeat
        const seenUrls = new Set<string>()
        const dedupedCitations: Citation[] = []
        for (const c of (data.citations ?? []) as Citation[]) {
          if (!c?.url_path || seenUrls.has(c.url_path)) continue
          seenUrls.add(c.url_path)
          dedupedCitations.push(c)
          if (dedupedCitations.length >= 3) break
        }
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: data.reply || "",
            citations: dedupedCitations,
            product_cards: data.product_cards,
            guardrail_blocked: data.guardrail_blocked,
          },
        ])
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: "网络连接异常，请稍后重试。" },
      ])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className={`fixed right-4 small:right-5 z-[55] font-sans transition-all ${
        isProductPage ? "bottom-32 small:bottom-5" : "bottom-5"
      }`}
    >
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          data-testid="ai-assistant-toggle"
          className="flex items-center gap-2 rounded-full bg-shop-primary px-4 py-2.5 small:py-3 text-xs small:text-sm font-medium text-white shadow-lg transition hover:opacity-95"
        >
          <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
          AI 导购顾问
        </button>
      ) : (
        <div
          data-testid="ai-assistant-panel"
          className="flex h-[540px] max-h-[75vh] small:max-h-[82vh] w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-zinc-200 bg-shop-primary px-4 py-3 text-white">
            <div>
              <div className="text-sm font-semibold">Forlz North 照明导购顾问</div>
              <div className="text-[11px] text-white/75">24/7 选灯建议 · 政策解答 · 订单查询</div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded px-2 py-1 text-xs text-white/80 hover:bg-white/10 hover:text-white"
              aria-label="Close AI assistant"
            >
              ✕
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 border-b border-zinc-100 bg-zinc-50 px-3 py-2">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void sendMessage(q)}
                disabled={loading}
                className="rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[11px] text-zinc-700 hover:border-shop-primary hover:text-shop-primary disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
            {messages.map((m, i) => (
              <div key={i} className={`flex flex-col gap-1.5 ${m.role === "user" ? "items-end" : "items-start"}`}>
                <div
                  className={`max-w-[90%] rounded-xl px-3 py-2.5 ${
                    m.role === "user"
                      ? "bg-shop-primary text-white whitespace-pre-wrap"
                      : m.guardrail_blocked
                        ? "border border-amber-300 bg-amber-50 text-amber-900"
                        : "bg-zinc-100 text-zinc-800"
                  }`}
                >
                  {m.role === "user" ? m.content : renderFormattedReply(m.content)}
                </div>

                {m.product_cards && m.product_cards.length > 0 && (
                  <div className="flex w-full flex-col gap-1.5">
                    {m.product_cards.slice(0, 3).map((card) => (
                      <div
                        key={card.variant_id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white p-2.5 shadow-sm"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-zinc-900">{card.title}</div>
                          <div className="text-[11px] text-zinc-500">
                            {card.variant_title} ·{" "}
                            <span className="font-semibold text-zinc-900">
                              {card.price != null
                                ? `${card.currency_code.toLowerCase() === "eur" ? "€" : "$"}${card.price}`
                                : "查看详情"}
                            </span>
                          </div>
                        </div>
                        <div className="flex shrink-0 gap-1.5">
                          <Link
                            href={card.product_url}
                            onClick={() => setOpen(false)}
                            className="rounded border border-zinc-300 px-2 py-1 text-[11px] text-zinc-700 hover:bg-zinc-50"
                          >
                            详情
                          </Link>
                          <a
                            href={card.buy_url}
                            className="rounded bg-[#1677ff] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#0958d9]"
                          >
                            去结账
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {m.citations && m.citations.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {m.citations.map((c, ci) => (
                      <Link
                        key={ci}
                        href={
                          c.url_path.startsWith(`/${countryCode}/`)
                            ? c.url_path
                            : `/${countryCode}${c.url_path}`
                        }
                        onClick={() => setOpen(false)}
                        className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[10px] text-blue-700 hover:underline"
                      >
                        参考: {c.title.split(" / ")[0]}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {loading && <div className="text-xs text-zinc-400">正在为您匹配灯具与政策信息…</div>}
          </div>

          <form
            className="flex gap-2 border-t border-zinc-200 p-2.5"
            onSubmit={(e) => {
              e.preventDefault()
              void sendMessage(input)
            }}
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入预算、房间场景、尺寸或售后问题..."
              className="flex-1 rounded-lg border border-zinc-300 px-3 py-2 text-xs focus:border-shop-primary focus:outline-none"
              disabled={loading}
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="rounded-lg bg-shop-primary px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              发送
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
