import { constants, createPrivateKey, createPublicKey, sign, verify, type KeyObject } from "node:crypto"
import { isCheckoutPaused } from "../../checkout/availability"

export const ALIPAY_PROD_GATEWAY = "https://openapi.alipay.com/gateway.do"

export interface AlipayConfig {
  enabled?: boolean
  env?: string
  gatewayUrl?: string
  appId?: string
  sellerId?: string
  privateKey?: string
  alipayPublicKey?: string
  notifyUrl?: string
  returnOrigins?: string[]
  returnUrl?: string
  usdToCnyRate?: number
  eurToCnyRate?: number
  currencyMode?: string
  demoSimulator?: boolean
}

function readRate(value?: string): number | undefined {
  const raw = value?.trim()
  if (!raw) return undefined
  return /^\d+(?:\.\d{1,8})?$/.test(raw) ? Number(raw) : NaN
}

export function resolveAlipayConfigFromEnv(env: Record<string, string | undefined> = process.env): AlipayConfig {
  return {
    enabled: !isCheckoutPaused(env) && env.ALIPAY_ENABLED === "true",
    env: env.ALIPAY_ENV ?? "production",
    gatewayUrl: env.ALIPAY_GATEWAY_URL ?? ALIPAY_PROD_GATEWAY,
    demoSimulator: env.ALIPAY_DEMO_SIMULATOR !== undefined && env.ALIPAY_DEMO_SIMULATOR !== "false",
    appId: env.ALIPAY_APP_ID?.trim(),
    sellerId: env.ALIPAY_SELLER_ID?.trim(),
    privateKey: env.ALIPAY_PRIVATE_KEY,
    alipayPublicKey: env.ALIPAY_PUBLIC_KEY,
    notifyUrl: env.ALIPAY_NOTIFY_URL?.trim(),
    returnOrigins: env.ALIPAY_RETURN_ORIGINS?.split(",").map(origin => origin.trim()),
    currencyMode: env.ALIPAY_CURRENCY_MODE ?? "cny_convert",
    usdToCnyRate: readRate(env.ALIPAY_USD_TO_CNY_RATE),
    eurToCnyRate: readRate(env.ALIPAY_EUR_TO_CNY_RATE),
  }
}

function officialEndpoint(config: AlipayConfig): boolean {
  return (config.enabled === undefined || config.enabled === true) &&
    (config.env === undefined || config.env === "production") &&
    (config.gatewayUrl === undefined || config.gatewayUrl === ALIPAY_PROD_GATEWAY) &&
    (config.demoSimulator === undefined || config.demoSimulator === false)
}

export function resolveAlipayGateway(config: AlipayConfig) {
  if (!officialEndpoint(config)) throw new Error("Alipay production gateway is unavailable")
  return { gateway: ALIPAY_PROD_GATEWAY, mode: "alipay_production" as const }
}

function strictHttps(value: unknown): URL | undefined {
  if (typeof value !== "string" || !value.startsWith("https://")) return
  try {
    const url = new URL(value)
    if (url.port || url.username || url.password || !/^[a-z0-9.-]+$/.test(url.hostname)) return
    if (value === url.origin || value === `${url.origin}${url.pathname}`) return url
  } catch { return undefined }
}

function approvedOrigin(value: string): string | undefined {
  const url = strictHttps(value)
  return url?.pathname === "/" ? url.origin : undefined
}

function approvedReturn(value: string, origins: string[]): boolean {
  const url = strictHttps(value)
  return !!url && /^\/[a-z]{2}\/checkout\/alipay-return$/.test(url.pathname) && origins.some(origin => approvedOrigin(origin) === url.origin)
}

function exactBase64(value: unknown): Buffer | undefined {
  if (typeof value !== "string" || !value || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return
  const bytes = Buffer.from(value, "base64")
  return bytes.toString("base64") === value ? bytes : undefined
}

function rsaKey(value: string | undefined, role: "private" | "public"): KeyObject {
  const invalid = () => new Error(`Invalid Alipay RSA2 ${role} key`)
  if (typeof value !== "string" || value.length > 32768) throw invalid()
  const material = value.replace(/\\r\\n|\\n/g, "\n").replace(/\r\n/g, "\n").trim()
  const label = role === "private" ? "PRIVATE KEY" : "PUBLIC KEY"
  const pem = /^-----BEGIN (.+?)-----\n([A-Za-z0-9+/=\n]+)\n-----END \1-----$/.exec(material)
  if (pem && pem[1] !== label && pem[1] !== `RSA ${label}`) throw invalid()
  const der = exactBase64((pem?.[2] ?? material).replace(/\s/g, ""))
  if (!der) throw invalid()
  const types = role === "private" ? ["pkcs8", "pkcs1"] as const : ["spki", "pkcs1"] as const
  for (const type of types) {
    if (pem && (type === "pkcs1") !== pem[1].startsWith("RSA ")) continue
    try {
      const key: KeyObject = role === "private" && type !== "spki"
        ? createPrivateKey({ key: der, format: "der", type })
        : createPublicKey({ key: der, format: "der", type: type as "spki" | "pkcs1" })
      if (key.type === role && key.asymmetricKeyType === "rsa" && (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048 &&
          key.export({ format: "der", type }).equals(der)) return key
    } catch { continue }
  }
  throw invalid()
}

function validRate(rate: unknown): rate is number {
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0 && rate <= 100_000_000 && Number(rate.toFixed(8)) === rate
}

function productionKeys(config: AlipayConfig): { merchant: KeyObject; platform: KeyObject } {
  const identifier = (value: unknown) => typeof value === "string" && /^\d{16}$/.test(value)
  if (!officialEndpoint(config) || !identifier(config.appId) || !identifier(config.sellerId) ||
      strictHttps(config.notifyUrl)?.pathname !== "/alipay/notify" || !Array.isArray(config.returnOrigins) ||
      !config.returnOrigins.length || !config.returnOrigins.every(approvedOrigin) ||
      (config.returnUrl !== undefined && !approvedReturn(config.returnUrl, config.returnOrigins)) ||
      (config.currencyMode !== undefined && config.currencyMode !== "cny_convert") ||
      [config.usdToCnyRate, config.eurToCnyRate].some(rate => rate !== undefined && !validRate(rate))) {
    throw new Error("Alipay production merchant is not configured")
  }
  const merchant = rsaKey(config.privateKey, "private")
  const platform = rsaKey(config.alipayPublicKey, "public")
  if (platform.equals(createPublicKey(merchant))) throw new Error("Merchant and Alipay platform keys must be distinct")
  return { merchant, platform }
}

export function isAlipayLiveConfigured(config: AlipayConfig): boolean {
  try { productionKeys(config); return true } catch { return false }
}

const maxFen = 10_000_000_000n

function amountFen(amount: unknown): bigint | undefined {
  if (typeof amount !== "string" || !/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(amount)) return
  const [whole, fraction = ""] = amount.split(".")
  const fen = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"))
  return fen > 0n && fen <= maxFen ? fen : undefined
}

function formattedAmount(fen: bigint): string {
  return `${fen / 100n}.${String(fen % 100n).padStart(2, "0")}`
}

export function convertAmountToCny(amount: number, currencyCode: string | undefined, config: AlipayConfig = {}) {
  const sourceCurrency = currencyCode?.toUpperCase()
  const fen = typeof amount === "number" ? amountFen(String(amount)) : undefined
  if (!fen || (config.currencyMode !== undefined && config.currencyMode !== "cny_convert")) throw new Error("Invalid Alipay amount or currency mode")
  const exchangeRate = sourceCurrency === "CNY" ? 1 : sourceCurrency === "USD" ? config.usdToCnyRate : sourceCurrency === "EUR" ? config.eurToCnyRate : undefined
  if (!validRate(exchangeRate)) throw new Error("Unsupported Alipay currency or missing exchange rate")
  const scale = 100_000_000n
  const scaledRate = BigInt(exchangeRate.toFixed(8).replace(".", ""))
  const cnyFen = (fen * scaledRate + scale / 2n) / scale
  if (cnyFen <= 0n || cnyFen > maxFen) throw new Error("Alipay CNY amount is outside the permitted range")
  return { cnyAmount: formattedAmount(cnyFen), exchangeRate, sourceCurrency: sourceCurrency! }
}

type SignParams = Record<string, string | number | undefined | null>

export function buildAlipaySignContent(params: SignParams, options: { excludeSignType?: boolean } = {}): string {
  return Object.keys(params).filter(name => name !== "sign" && !(options.excludeSignType && name === "sign_type") &&
    params[name] !== undefined && params[name] !== null && params[name] !== "")
    .sort().map(name => `${name}=${params[name]}`).join("&")
}

function signContent(content: string, merchant: KeyObject): string {
  return sign("sha256", Buffer.from(content), { key: merchant, padding: constants.RSA_PKCS1_PADDING }).toString("base64")
}

function verifyContent(content: string, signature: unknown, platform: KeyObject): boolean {
  const bytes = exactBase64(signature)
  return !!bytes && verify("sha256", Buffer.from(content), { key: platform, padding: constants.RSA_PKCS1_PADDING }, bytes)
}

export function signAlipayRsa2(params: SignParams, privateKey: string): string {
  return signContent(buildAlipaySignContent(params), rsaKey(privateKey, "private"))
}

export function verifyAlipayRsa2(params: SignParams, alipayPublicKey: string): boolean {
  try {
    return params.sign_type === "RSA2" && verifyContent(buildAlipaySignContent(params, { excludeSignType: true }), params.sign, rsaKey(alipayPublicKey, "public"))
  } catch { return false }
}

const shanghaiTimestamp = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
})

export function formatAlipayTimestamp(date = new Date()): string {
  return shanghaiTimestamp.format(date)
}

type PayMethod = "alipay.trade.page.pay" | "alipay.trade.wap.pay"
type ApiMethod = "alipay.trade.query" | "alipay.trade.refund"
const merchantId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value)
const platformTradeId = (value: unknown): value is string => typeof value === "string" && /^\d{1,64}$/.test(value)

function signedRequest(appId: string, key: KeyObject, method: PayMethod | ApiMethod, biz: Record<string, string>, now?: Date, callbacks: Record<string, string> = {}) {
  const params: Record<string, string> = {
    app_id: appId, method, format: "JSON", charset: "utf-8", sign_type: "RSA2", version: "1.0",
    timestamp: formatAlipayTimestamp(now), biz_content: JSON.stringify(biz), ...callbacks,
  }
  params.sign = signContent(buildAlipaySignContent(params), key)
  return params
}

export function buildAlipayPagePayUrl(input: {
  outTradeNo: string; totalAmount: string; subject: string; config: AlipayConfig; returnUrl?: string; method?: PayMethod; now?: Date
}) {
  const { config } = input
  const { merchant } = productionKeys(config)
  const method = input.method ?? "alipay.trade.page.pay"
  const amount = amountFen(input.totalAmount)
  if (!merchantId(input.outTradeNo) || !amount || !input.subject?.trim() ||
      (method !== "alipay.trade.page.pay" && method !== "alipay.trade.wap.pay")) throw new Error("Invalid Alipay payment request")
  const callbacks: Record<string, string> = { notify_url: config.notifyUrl! }
  const returnUrl = input.returnUrl ?? config.returnUrl
  if (returnUrl !== undefined) {
    if (!approvedReturn(returnUrl, config.returnOrigins!)) throw new Error("Unapproved Alipay return URL")
    callbacks.return_url = returnUrl
  }
  const params = signedRequest(config.appId!, merchant, method, {
    out_trade_no: input.outTradeNo, seller_id: config.sellerId!, total_amount: formattedAmount(amount),
    subject: input.subject.slice(0, 128), product_code: method === "alipay.trade.page.pay" ? "FAST_INSTANT_TRADE_PAY" : "QUICK_WAP_WAY",
  }, input.now, callbacks)
  return { mode: "alipay_production" as const, payUrl: `${ALIPAY_PROD_GATEWAY}?${new URLSearchParams(params)}`, params }
}

function invalidResponse(): never { throw new Error("Invalid Alipay gateway response") }

function rawEnvelopeMembers(json: string): Map<string, string> {
  const token = /[ \t\r\n]*("(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"|[{}\[\],:]|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/y
  const next = () => token.exec(json)?.[1] ?? invalidResponse()
  const members = new Map<string, string>()

  function readValue(first: string, depth: number): void {
    if (depth > 32 || first === "," || first === ":" || first === "}" || first === "]") invalidResponse()
    if (first !== "{" && first !== "[") return
    const object = first === "{"
    const close = object ? "}" : "]"
    const names = new Set<string>()
    let current = next()
    if (current === close) return
    for (;;) {
      let name: string | undefined
      if (object) {
        if (!current.startsWith('"') || next() !== ":") invalidResponse()
        name = JSON.parse(current) as string
        if (names.has(name)) invalidResponse()
        names.add(name)
        current = next()
      }
      const start = token.lastIndex - current.length
      readValue(current, depth + 1)
      if (depth === 0 && name !== undefined) members.set(name, json.slice(start, token.lastIndex))
      const delimiter = next()
      if (delimiter === close) return
      if (delimiter !== ",") invalidResponse()
      current = next()
    }
  }

  const first = next()
  if (first !== "{") invalidResponse()
  readValue(first, 0)
  if (!/^[ \r\n\t]*$/.test(json.slice(token.lastIndex))) invalidResponse()
  return members
}

async function responseText(response: Response): Promise<string> {
  const limit = 256 * 1024
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel()
    return invalidResponse()
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > limit) { await reader.cancel(); return invalidResponse() }
      chunks.push(chunk.value)
    }
  } finally { reader.releaseLock() }
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks, size))
}

type ApiCall = { config: AlipayConfig; fetchImpl?: typeof fetch; now?: Date }
type TradeLookup = { outTradeNo?: string; tradeNo?: string }
type ApiPayload = Record<string, unknown>

async function callOpenApi(method: ApiMethod, biz: Record<string, string>, input: ApiCall): Promise<ApiPayload> {
  const { config, fetchImpl = fetch } = input
  const keys = productionKeys(config)
  const params = signedRequest(config.appId!, keys.merchant, method, biz, input.now)
  const response = await fetchImpl(ALIPAY_PROD_GATEWAY, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" }, body: new URLSearchParams(params).toString(),
  })
  const members = rawEnvelopeMembers(await responseText(response))
  const name = `${method.replace(/\./g, "_")}_response`
  const node = members.get(name)
  const signature = members.get("sign")
  if (!node?.startsWith("{") || !signature || [...members.keys()].some(key => key.endsWith("_response") && key !== name) ||
      (members.has("sign_type") && JSON.parse(members.get("sign_type")!) !== "RSA2") ||
      !verifyContent(node, JSON.parse(signature), keys.platform)) return invalidResponse()
  return JSON.parse(node) as ApiPayload
}

function tradeMatches(resp: ApiPayload, lookup: TradeLookup, config: AlipayConfig): boolean {
  return merchantId(resp.out_trade_no) && (resp.trade_no === undefined || platformTradeId(resp.trade_no)) &&
    (lookup.outTradeNo === undefined || lookup.outTradeNo === resp.out_trade_no) &&
    (lookup.tradeNo === undefined || lookup.tradeNo === resp.trade_no) &&
    (resp.app_id === undefined || resp.app_id === config.appId) && (resp.seller_id === undefined || resp.seller_id === config.sellerId)
}

function asString(value: unknown): string | undefined { return typeof value === "string" ? value : undefined }

function resultCodes(resp: ApiPayload) {
  return { code: asString(resp.code), msg: asString(resp.msg), subCode: asString(resp.sub_code), subMsg: asString(resp.sub_msg) }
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

export async function queryAlipayTrade(input: ApiCall & TradeLookup): Promise<AlipayTradeQueryResult> {
  if ((!input.outTradeNo && !input.tradeNo) || (input.outTradeNo !== undefined && !merchantId(input.outTradeNo)) ||
      (input.tradeNo !== undefined && !platformTradeId(input.tradeNo))) return { ok: false, msg: "Invalid Alipay trade reference" }
  const biz: Record<string, string> = {}
  if (input.outTradeNo) biz.out_trade_no = input.outTradeNo
  if (input.tradeNo) biz.trade_no = input.tradeNo
  try {
    const resp = await callOpenApi("alipay.trade.query", biz, input)
    if (resp.code !== "10000") return { ok: false, ...resultCodes(resp) }
    const status = asString(resp.trade_status)
    const paid = status === "TRADE_SUCCESS" || status === "TRADE_FINISHED"
    const amount = amountFen(resp.total_amount)
    if (!tradeMatches(resp, input, input.config) || (!paid && status !== "WAIT_BUYER_PAY" && status !== "TRADE_CLOSED") ||
        (paid && (!platformTradeId(resp.trade_no) || !amount)) || (resp.total_amount !== undefined && !amount)) invalidResponse()
    return {
      ok: true, ...resultCodes(resp), tradeStatus: status, outTradeNo: asString(resp.out_trade_no),
      tradeNo: asString(resp.trade_no), totalAmount: amount ? formattedAmount(amount) : undefined, buyerLogonId: asString(resp.buyer_logon_id),
    }
  } catch { return { ok: false, msg: "Unable to verify Alipay trade query" } }
}

type RefundInput = ApiCall & {
  outTradeNo: string; tradeNo?: string; refundAmount: string; expectedRefundFee?: string; outRequestNo: string; refundReason?: string
}

export async function refundAlipayTrade(input: RefundInput): Promise<{ ok: boolean; code?: string; msg?: string; subMsg?: string; refundFee?: string }> {
  const refund = amountFen(input.refundAmount)
  const expected = amountFen(input.expectedRefundFee ?? input.refundAmount)
  if (!merchantId(input.outTradeNo) || !merchantId(input.outRequestNo) || (input.tradeNo !== undefined && !platformTradeId(input.tradeNo)) ||
      !refund || !expected || expected < refund) return { ok: false, msg: "Invalid Alipay refund request" }
  const biz: Record<string, string> = { out_trade_no: input.outTradeNo, out_request_no: input.outRequestNo, refund_amount: formattedAmount(refund) }
  if (input.tradeNo) biz.trade_no = input.tradeNo
  if (input.refundReason) biz.refund_reason = input.refundReason
  try {
    const resp = await callOpenApi("alipay.trade.refund", biz, input)
    if (resp.code !== "10000") return { ok: false, ...resultCodes(resp) }
    if (!tradeMatches(resp, input, input.config) || !platformTradeId(resp.trade_no) || amountFen(resp.refund_fee) !== expected ||
        (resp.out_request_no !== undefined && resp.out_request_no !== input.outRequestNo)) invalidResponse()
    return { ok: true, ...resultCodes(resp), refundFee: formattedAmount(expected) }
  } catch { return { ok: false, msg: "Unable to verify Alipay refund; reconcile using the same refund request ID" } }
}
