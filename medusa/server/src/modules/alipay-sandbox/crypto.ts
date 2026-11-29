import { createHmac, createSign, createVerify, timingSafeEqual } from "node:crypto"

export const ALIPAY_SANDBOX_GATEWAY = "https://openapi-sandbox.dl.alipaydev.com/gateway.do"

export interface AlipayConfig {
  appId?: string
  privateKey?: string
  alipayPublicKey?: string
  gatewayUrl?: string
  notifyUrl?: string
  returnUrl?: string
  webhookSecret?: string
  demoSimulator?: boolean
}

function normalizePem(key: string, kind: "PRIVATE KEY" | "PUBLIC KEY"): string {
  const trimmed = key.trim().replace(/\\n/g, "\n")
  if (trimmed.includes("-----BEGIN ")) return trimmed
  const clean = trimmed.replace(/\s+/g, "")
  const wrapped = clean.match(/.{1,64}/g)?.join("\n") ?? clean
  return `-----BEGIN ${kind}-----\n${wrapped}\n-----END ${kind}-----`
}

/**
 * Alipay OpenAPI canonical signing string: sort non-empty params by ASCII key,
 * exclude `sign` (and `sign_type` during callback verification).
 */
export function buildAlipaySignContent(
  params: Record<string, string | number | undefined | null>,
  options: { excludeSignType?: boolean } = {}
): string {
  return Object.keys(params)
    .filter((k) => {
      if (k === "sign") return false
      if (options.excludeSignType && k === "sign_type") return false
      const v = params[k]
      return v !== undefined && v !== null && String(v) !== ""
    })
    .sort()
    .map((k) => `${k}=${String(params[k])}`)
    .join("&")
}

export function signAlipayRsa2(
  params: Record<string, string | number | undefined | null>,
  privateKey: string
): string {
  const content = buildAlipaySignContent(params)
  const signer = createSign("RSA-SHA256")
  signer.update(content, "utf8")
  return signer.sign(normalizePem(privateKey, "PRIVATE KEY"), "base64")
}

export function verifyAlipayRsa2(
  params: Record<string, string | number | undefined | null>,
  alipayPublicKey: string
): boolean {
  const sign = typeof params.sign === "string" ? params.sign : ""
  if (!sign) return false
  const content = buildAlipaySignContent(params, { excludeSignType: true })
  try {
    const verifier = createVerify("RSA-SHA256")
    verifier.update(content, "utf8")
    return verifier.verify(normalizePem(alipayPublicKey, "PUBLIC KEY"), sign, "base64")
  } catch {
    return false
  }
}

export function signDemoWebhook(
  params: Record<string, string | number | undefined | null>,
  secret: string
): string {
  const content = buildAlipaySignContent(params, { excludeSignType: true })
  return createHmac("sha256", secret).update(content, "utf8").digest("hex")
}

export function verifyDemoWebhook(
  params: Record<string, string | number | undefined | null>,
  secret: string
): boolean {
  const provided = typeof params.sign === "string" ? params.sign : ""
  if (!provided || !secret) return false
  const expected = signDemoWebhook(params, secret)
  const a = Buffer.from(provided, "utf8")
  const b = Buffer.from(expected, "utf8")
  return a.length === b.length && timingSafeEqual(a, b)
}

export function formatAlipayTimestamp(date = new Date()): string {
  // Alipay requires Asia/Shanghai (UTC+8) YYYY-MM-DD HH:mm:ss
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00"
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`
}

export function buildAlipayPagePayUrl(input: {
  outTradeNo: string
  totalAmount: string
  subject: string
  config: AlipayConfig
  now?: Date
}): { mode: "alipay_sandbox" | "demo_simulator"; payUrl: string | null; params: Record<string, string> } {
  const { config } = input
  const gateway = config.gatewayUrl || ALIPAY_SANDBOX_GATEWAY
  const bizContent = JSON.stringify({
    out_trade_no: input.outTradeNo,
    product_code: "FAST_INSTANT_TRADE_PAY",
    total_amount: input.totalAmount,
    subject: input.subject.slice(0, 128),
  })

  if (config.appId && config.privateKey) {
    const params: Record<string, string> = {
      app_id: config.appId,
      method: "alipay.trade.page.pay",
      format: "JSON",
      charset: "utf-8",
      sign_type: "RSA2",
      timestamp: formatAlipayTimestamp(input.now),
      version: "1.0",
      biz_content: bizContent,
      ...(config.notifyUrl ? { notify_url: config.notifyUrl } : {}),
      ...(config.returnUrl ? { return_url: config.returnUrl } : {}),
    }
    const sign = signAlipayRsa2(params, config.privateKey)
    const signed = { ...params, sign }
    const query = new URLSearchParams(signed).toString()
    return { mode: "alipay_sandbox", payUrl: `${gateway}?${query}`, params: signed }
  }

  return {
    mode: "demo_simulator",
    payUrl: null,
    params: {
      out_trade_no: input.outTradeNo,
      total_amount: input.totalAmount,
      subject: input.subject.slice(0, 128),
    },
  }
}
