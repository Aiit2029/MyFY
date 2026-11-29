import { createHmac, createSign, createVerify, timingSafeEqual } from "node:crypto"

export const ALIPAY_SANDBOX_GATEWAY = "https://openapi-sandbox.dl.alipaydev.com/gateway.do"
export const ALIPAY_PROD_GATEWAY = "https://openapi.alipay.com/gateway.do"

export interface AlipayConfig {
  appId?: string
  privateKey?: string
  alipayPublicKey?: string
  gatewayUrl?: string
  env?: "production" | "sandbox"
  notifyUrl?: string
  returnUrl?: string
  webhookSecret?: string
  demoSimulator?: boolean
  usdToCnyRate?: number
  eurToCnyRate?: number
  currencyMode?: "cny_convert" | "passthrough"
}

export function resolveAlipayConfigFromEnv(
  env: Record<string, string | undefined> = process.env
): AlipayConfig {
  const rawEnv = (env.ALIPAY_ENV || "").trim().toLowerCase()
  const rawGateway = (env.ALIPAY_GATEWAY_URL || "").trim()
  const isProd =
    rawEnv === "production" ||
    rawEnv === "prod" ||
    (rawGateway.includes("openapi.alipay.com") && !rawGateway.includes("sandbox"))

  const usdRate = Number(env.ALIPAY_USD_TO_CNY_RATE || "7.20")
  const eurRate = Number(env.ALIPAY_EUR_TO_CNY_RATE || "7.80")

  return {
    appId: (env.ALIPAY_APP_ID || "").trim() || undefined,
    privateKey: (env.ALIPAY_PRIVATE_KEY || "").trim() || undefined,
    alipayPublicKey: (env.ALIPAY_PUBLIC_KEY || "").trim() || undefined,
    env: isProd ? "production" : "sandbox",
    gatewayUrl: rawGateway || (isProd ? ALIPAY_PROD_GATEWAY : ALIPAY_SANDBOX_GATEWAY),
    notifyUrl: (env.ALIPAY_NOTIFY_URL || "").trim() || undefined,
    returnUrl: (env.ALIPAY_RETURN_URL || "").trim() || undefined,
    webhookSecret: (env.ALIPAY_WEBHOOK_SECRET || env.JWT_SECRET || "").trim() || undefined,
    demoSimulator: env.ALIPAY_DEMO_SIMULATOR !== "false",
    usdToCnyRate: Number.isFinite(usdRate) && usdRate > 0 ? usdRate : 7.2,
    eurToCnyRate: Number.isFinite(eurRate) && eurRate > 0 ? eurRate : 7.8,
    currencyMode: env.ALIPAY_CURRENCY_MODE === "passthrough" ? "passthrough" : "cny_convert",
  }
}

export function isAlipayLiveConfigured(config: AlipayConfig): boolean {
  return Boolean(config.appId?.trim() && config.privateKey?.trim())
}

export function resolveAlipayGateway(config: AlipayConfig): {
  gateway: string
  mode: "alipay_production" | "alipay_sandbox"
} {
  const configured = config.gatewayUrl?.trim()
  const isProd =
    config.env === "production" ||
    Boolean(configured && configured.includes("openapi.alipay.com") && !configured.includes("sandbox"))
  const gateway = configured || (isProd ? ALIPAY_PROD_GATEWAY : ALIPAY_SANDBOX_GATEWAY)
  return { gateway, mode: isProd ? "alipay_production" : "alipay_sandbox" }
}

export function convertAmountToCny(
  amount: number,
  currencyCode: string | undefined,
  config: AlipayConfig = {}
): { cnyAmount: string; exchangeRate: number; sourceCurrency: string } {
  const cur = (currencyCode || "usd").toLowerCase()
  const safeAmount = Number.isFinite(amount) && amount >= 0 ? amount : 0
  if (cur === "cny" || cur === "rmb" || config.currencyMode === "passthrough") {
    return {
      cnyAmount: safeAmount.toFixed(2),
      exchangeRate: 1,
      sourceCurrency: cur.toUpperCase(),
    }
  }
  const rate =
    cur === "eur"
      ? config.eurToCnyRate ?? 7.8
      : cur === "usd"
        ? config.usdToCnyRate ?? 7.2
        : 1
  const cny = Math.max(0.01, Math.round(safeAmount * rate * 100) / 100)
  return {
    cnyAmount: (safeAmount === 0 ? 0 : cny).toFixed(2),
    exchangeRate: rate,
    sourceCurrency: cur.toUpperCase(),
  }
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
  const pem = normalizePem(privateKey, "PRIVATE KEY")
  try {
    const signer = createSign("RSA-SHA256")
    signer.update(content, "utf8")
    return signer.sign(pem, "base64")
  } catch {
    // Fallback for PKCS#1 raw base64 private keys exported by Alipay Key Generator
    const clean = privateKey.trim().replace(/\\n/g, "\n")
    if (!clean.includes("-----BEGIN ")) {
      const wrapped = clean.replace(/\s+/g, "").match(/.{1,64}/g)?.join("\n") ?? clean
      const rsaPem = `-----BEGIN RSA PRIVATE KEY-----\n${wrapped}\n-----END RSA PRIVATE KEY-----`
      const signer = createSign("RSA-SHA256")
      signer.update(content, "utf8")
      return signer.sign(rsaPem, "base64")
    }
    throw new Error("Invalid Alipay RSA2 private key format")
  }
}

export function verifyAlipayRsa2(
  params: Record<string, string | number | undefined | null>,
  alipayPublicKey: string
): boolean {
  const sign = typeof params.sign === "string" ? params.sign : ""
  if (!sign || !alipayPublicKey?.trim()) return false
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
  returnUrl?: string
  notifyUrl?: string
  method?: "alipay.trade.page.pay" | "alipay.trade.wap.pay"
  now?: Date
}): {
  mode: "alipay_production" | "alipay_sandbox" | "demo_simulator"
  payUrl: string | null
  params: Record<string, string>
} {
  const { config } = input
  const method = input.method ?? "alipay.trade.page.pay"
  const productCode = method === "alipay.trade.wap.pay" ? "QUICK_WAP_WAY" : "FAST_INSTANT_TRADE_PAY"
  const bizContent = JSON.stringify({
    out_trade_no: input.outTradeNo,
    product_code: productCode,
    total_amount: input.totalAmount,
    subject: input.subject.slice(0, 128),
  })

  if (isAlipayLiveConfigured(config)) {
    const { gateway, mode } = resolveAlipayGateway(config)
    const notifyUrl = input.notifyUrl ?? config.notifyUrl
    const returnUrl = input.returnUrl ?? config.returnUrl
    const params: Record<string, string> = {
      app_id: config.appId!,
      method,
      format: "JSON",
      charset: "utf-8",
      sign_type: "RSA2",
      timestamp: formatAlipayTimestamp(input.now),
      version: "1.0",
      biz_content: bizContent,
      ...(notifyUrl ? { notify_url: notifyUrl } : {}),
      ...(returnUrl ? { return_url: returnUrl } : {}),
    }
    const sign = signAlipayRsa2(params, config.privateKey!)
    const signed = { ...params, sign }
    const query = new URLSearchParams(signed).toString()
    return { mode, payUrl: `${gateway}?${query}`, params: signed }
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

export interface AlipayTradeQueryResult {
  ok: boolean
  code?: string
  msg?: string
  subCode?: string
  subMsg?: string
  tradeNo?: string
  outTradeNo?: string
  tradeStatus?: string
  totalAmount?: string
  buyerLogonId?: string
}

export async function queryAlipayTrade(input: {
  outTradeNo?: string
  tradeNo?: string
  config: AlipayConfig
  fetchImpl?: typeof fetch
  now?: Date
}): Promise<AlipayTradeQueryResult> {
  const { config } = input
  if (!isAlipayLiveConfigured(config)) {
    return { ok: false, msg: "Alipay credentials not configured" }
  }
  const { gateway } = resolveAlipayGateway(config)
  const biz: Record<string, string> = {}
  if (input.outTradeNo) biz.out_trade_no = input.outTradeNo
  if (input.tradeNo) biz.trade_no = input.tradeNo

  const params: Record<string, string> = {
    app_id: config.appId!,
    method: "alipay.trade.query",
    format: "JSON",
    charset: "utf-8",
    sign_type: "RSA2",
    timestamp: formatAlipayTimestamp(input.now),
    version: "1.0",
    biz_content: JSON.stringify(biz),
  }
  const sign = signAlipayRsa2(params, config.privateKey!)
  const body = new URLSearchParams({ ...params, sign }).toString()

  const doFetch = input.fetchImpl ?? fetch
  const res = await doFetch(gateway, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
    body,
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json()) as {
    alipay_trade_query_response?: {
      code?: string
      msg?: string
      sub_code?: string
      sub_msg?: string
      trade_no?: string
      out_trade_no?: string
      trade_status?: string
      total_amount?: string
      buyer_logon_id?: string
    }
  }
  const resp = json.alipay_trade_query_response
  if (!resp) return { ok: false, msg: "Invalid Alipay query response" }
  return {
    ok: resp.code === "10000",
    code: resp.code,
    msg: resp.msg,
    subCode: resp.sub_code,
    subMsg: resp.sub_msg,
    tradeNo: resp.trade_no,
    outTradeNo: resp.out_trade_no,
    tradeStatus: resp.trade_status,
    totalAmount: resp.total_amount,
    buyerLogonId: resp.buyer_logon_id,
  }
}

export async function refundAlipayTrade(input: {
  outTradeNo: string
  tradeNo?: string
  refundAmount: string
  outRequestNo: string
  refundReason?: string
  config: AlipayConfig
  fetchImpl?: typeof fetch
  now?: Date
}): Promise<{ ok: boolean; code?: string; msg?: string; subMsg?: string; refundFee?: string }> {
  const { config } = input
  if (!isAlipayLiveConfigured(config)) {
    return { ok: false, msg: "Alipay credentials not configured" }
  }
  const { gateway } = resolveAlipayGateway(config)
  const biz: Record<string, string> = {
    out_trade_no: input.outTradeNo,
    refund_amount: input.refundAmount,
    out_request_no: input.outRequestNo,
    ...(input.tradeNo ? { trade_no: input.tradeNo } : {}),
    ...(input.refundReason ? { refund_reason: input.refundReason } : {}),
  }
  const params: Record<string, string> = {
    app_id: config.appId!,
    method: "alipay.trade.refund",
    format: "JSON",
    charset: "utf-8",
    sign_type: "RSA2",
    timestamp: formatAlipayTimestamp(input.now),
    version: "1.0",
    biz_content: JSON.stringify(biz),
  }
  const sign = signAlipayRsa2(params, config.privateKey!)
  const body = new URLSearchParams({ ...params, sign }).toString()

  const doFetch = input.fetchImpl ?? fetch
  const res = await doFetch(gateway, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
    body,
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json()) as {
    alipay_trade_refund_response?: {
      code?: string
      msg?: string
      sub_msg?: string
      refund_fee?: string
    }
  }
  const resp = json.alipay_trade_refund_response
  return {
    ok: resp?.code === "10000",
    code: resp?.code,
    msg: resp?.msg,
    subMsg: resp?.sub_msg,
    refundFee: resp?.refund_fee,
  }
}
