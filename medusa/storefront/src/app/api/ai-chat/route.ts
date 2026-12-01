import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { checkRateLimit, requestClientKey } from "@lib/util/rate-limit"

const BACKEND_URL =
  process.env.MEDUSA_BACKEND_URL ||
  process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL ||
  "http://localhost:9000"
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""

export async function POST(request: Request) {
  const rate = checkRateLimit(requestClientKey(request, "ai-chat"), 25, 60_000)
  if (!rate.allowed) {
    return NextResponse.json(
      { message: "Too many requests. Please try again shortly." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds), "Cache-Control": "no-store" } }
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ message: "Invalid JSON body" }, { status: 400 })
  }

  const cookieStore = await cookies()
  const jwt = cookieStore.get("_medusa_jwt")?.value
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-publishable-api-key": PUBLISHABLE_KEY,
    ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
  }

  try {
    const upstream = await fetch(`${BACKEND_URL}/store/myfy/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    })
    const data = await upstream.json().catch(() => ({ message: "AI service returned invalid response" }))
    return NextResponse.json(data, {
      status: upstream.status,
      headers: { "Cache-Control": "private, no-store" },
    })
  } catch {
    return NextResponse.json(
      { message: "The lighting concierge is temporarily unavailable. Please try again shortly." },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    )
  }
}
