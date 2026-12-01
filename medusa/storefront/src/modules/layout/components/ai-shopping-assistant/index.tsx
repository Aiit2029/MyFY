"use client"

import Link from "next/link"
import { useParams, usePathname } from "next/navigation"
import React, { useEffect, useRef, useState } from "react"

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
  "Pendant lights under $150?",
  "Shipping, 30-day returns & 2-year warranty?",
  "Which payment methods are available?",
  "预算 200 美元内推荐一款餐厅吊灯",
]

/** Safe pure-React inline markdown renderer (bold, markdown links, and bare /buy/ or /us/ paths; zero innerHTML) */
function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  const pattern =
    /(\*\*[^*]+\*\*|\[[^\]]+\]\((\/[^)\s]*)\)|`([^`]+)`|(?<![A-Za-z0-9_/-])(\/(?:buy|us|eu)\/[A-Za-z0-9_.:/-]+))/g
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
    } else if (match[3]) {
      const code = match[3]
      if (code.startsWith("/buy/")) {
        nodes.push(
          <a
            key={`cb-${key++}`}
            href={code}
            className="inline-flex items-center rounded bg-[#1677ff]/10 px-1.5 py-0.5 text-[11px] font-medium text-[#1677ff] hover:underline"
          >
            Quick Checkout →
          </a>
        )
      } else {
        nodes.push(
          <code key={`c-${key++}`} className="rounded bg-zinc-200/70 px-1 py-0.5 text-[11px]">
            {code}
          </code>
        )
      }
    } else if (match[4]) {
      const path = match[4].replace(/[.,;!?]+$/, "")
      const trailing = match[4].slice(path.length)
      const isBuy = path.startsWith("/buy/")
      nodes.push(
        <a
          key={`p-${key++}`}
          href={path}
          className={
            isBuy
              ? "inline-flex items-center rounded bg-[#1677ff]/10 px-1.5 py-0.5 text-[11px] font-medium text-[#1677ff] hover:underline"
              : "underline text-[#1677ff] hover:text-[#0958d9] font-medium"
          }
        >
          {isBuy ? "Quick Checkout →" : path}
        </a>
      )
      if (trailing) nodes.push(trailing)
    } else {
      const m = /^\[([^\]]+)\]\((\/[^)\s]*)\)$/.exec(token)
      if (m && !m[2].startsWith("//") && !m[2].includes("\\")) {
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

function isTableSeparator(line: string): boolean {
  const cells = parseTableRow(line)
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell))
}

function parseTableRow(line: string): string[] {
  const text = line.trim()
  const cells = [""]
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === "\\" && (text[index + 1] === "|" || text[index + 1] === "\\")) {
      cells[cells.length - 1] += text[++index]
    } else if (char === "|") {
      cells.push("")
    } else {
      cells[cells.length - 1] += char
    }
  }
  if (text.startsWith("|")) cells.shift()
  if (cells[cells.length - 1] === "" && text.endsWith("|")) cells.pop()
  return cells.map((cell) => cell.trim())
}

function renderFormattedReply(content: string): React.ReactNode {
  const lines = content.split(/\r?\n/)
  const blocks: React.ReactNode[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) {
      blocks.push(<div key={`sp-${i}`} className="h-1" />)
      continue
    }

    // Markdown table block -> clean styled HTML table (never leaks raw |---|---|)
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(line)
      const rows: string[][] = []
      let j = i + 2
      while (j < lines.length && lines[j].trim().includes("|")) {
        rows.push(parseTableRow(lines[j]))
        j++
      }
      blocks.push(
        <div key={`tbl-${i}`} className="my-1.5 overflow-x-auto rounded-lg border border-zinc-200 bg-white">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-zinc-50 text-zinc-600">
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi} className="px-2 py-1.5 font-semibold border-b border-zinc-200">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-2 py-1.5 text-zinc-800 align-top">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      i = j - 1
      continue
    }

    if (line.startsWith("### ")) {
      blocks.push(
        <p key={i} className="font-semibold text-zinc-900 text-xs pt-1">
          {renderInline(line.slice(4))}
        </p>
      )
    } else if (line.startsWith("## ")) {
      blocks.push(
        <p key={i} className="font-semibold text-zinc-900 text-[13px] pt-1">
          {renderInline(line.slice(3))}
        </p>
      )
    } else if (line.startsWith("- ") || line.startsWith("• ")) {
      blocks.push(
        <div key={i} className="flex gap-1.5 pl-1">
          <span className="text-zinc-400">•</span>
          <span className="flex-1">{renderInline(line.slice(2))}</span>
        </div>
      )
    } else {
      blocks.push(<p key={i}>{renderInline(line)}</p>)
    }
  }

  return <div className="space-y-1.5 leading-relaxed">{blocks}</div>
}

export default function AiShoppingAssistant({ inNorthHeader = false }: { inNorthHeader?: boolean }) {
  const params = useParams()
  const pathname = usePathname()
  const countryCode = typeof params?.countryCode === "string" ? params.countryCode : "us"
  // P1-9: Lift FAB above the mobile sticky Buy Bar on product detail pages so zero pixels overlap
  const isProductPage = Boolean(pathname && pathname.includes("/products/"))

  const [open, setOpen] = useState(false)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (open && inNorthHeader) closeRef.current?.focus({ preventScroll: true })
  }, [open, inNorthHeader])
  const closePanel = () => {
    setOpen(false)
    if (inNorthHeader) requestAnimationFrame(() => toggleRef.current?.focus({ preventScroll: true }))
  }
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content:
        "Welcome to **Forlz North Lighting Concierge**. Ask me to recommend fixtures by budget or room, explain shipping, 30-day returns & 2-year warranty, or check your order status (English / 中文).",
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
          { role: "assistant", content: data.message || "Unable to send your message. Please try again." },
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
        { role: "assistant", content: "Connection failed. Please try again." },
      ])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className={`${inNorthHeader ? isProductPage ? "small:fixed small:left-5" : "small:fixed small:right-5" : "fixed right-4 small:right-5"} z-[55] font-sans transition-all ${
        isProductPage ? "bottom-32 small:bottom-5" : "bottom-5"
      }`}
    >
      {!open ? (
        <button
          type="button"
          ref={toggleRef}
          onClick={() => setOpen(true)}
          aria-label={inNorthHeader ? "Lighting concierge" : undefined}
          aria-haspopup={inNorthHeader ? "dialog" : undefined}
          data-testid="ai-assistant-toggle"
          className="flex items-center gap-2 rounded-full bg-shop-primary px-4 py-2.5 small:py-3 text-xs small:text-sm font-medium text-white shadow-lg transition hover:opacity-95"
        >
          {inNorthHeader && <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="small:hidden"><path d="M20.5 11.1a7.9 7.9 0 0 1-8.2 7.6 9.2 9.2 0 0 1-2.8-.4l-4.6 1.4 1-3.7a7.2 7.2 0 0 1-1.9-4.9 7.9 7.9 0 0 1 8.3-7.5 7.9 7.9 0 0 1 8.2 7.5Z"/><path d="M8.5 10.6h7M8.5 13.5h4"/></svg>}
          <span className={`${inNorthHeader ? "hidden small:inline-block" : "inline-block"} h-2 w-2 rounded-full bg-emerald-400`} />
          <span className={inNorthHeader ? "hidden small:inline" : undefined}>Lighting Concierge</span>
        </button>
      ) : (
        <div
          data-testid="ai-assistant-panel"
          role={inNorthHeader ? "dialog" : undefined}
          aria-label={inNorthHeader ? "Lighting concierge" : undefined}
          onKeyDown={event => { if (inNorthHeader && event.key === "Escape") { event.stopPropagation(); closePanel() } }}
          className="flex h-[540px] max-h-[75vh] small:max-h-[82vh] w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-zinc-200 bg-shop-primary px-4 py-3 text-white">
            <div>
              <div className="text-sm font-semibold">Forlz North Lighting Concierge</div>
              <div className="text-[11px] text-white/75">24/7 Fixture Advice · Policies · Orders (EN/中文)</div>
            </div>
            <button
              type="button"
              ref={closeRef}
              onClick={closePanel}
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
                                : "View details"}
                            </span>
                          </div>
                        </div>
                        <div className="flex shrink-0 gap-1.5">
                          <Link
                            href={card.product_url}
                            onClick={() => setOpen(false)}
                            className="rounded border border-zinc-300 px-2 py-1 text-[11px] text-zinc-700 hover:bg-zinc-50"
                          >
                            View
                          </Link>
                          <a
                            href={card.buy_url}
                            className="rounded bg-[#1677ff] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#0958d9]"
                          >
                            Buy Now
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
                        Source: {c.title.split(" / ")[0]}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {loading && <div className="text-xs text-zinc-400">Checking catalog &amp; store policies…</div>}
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
              placeholder="Ask by budget, room, voltage, shipping, or order..."
              className="flex-1 rounded-lg border border-zinc-300 px-3 py-2 text-xs focus:border-shop-primary focus:outline-none"
              disabled={loading}
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="rounded-lg bg-shop-primary px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              Send
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
