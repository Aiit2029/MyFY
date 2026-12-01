import { existsSync, readFileSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { runInNewContext } from "node:vm"
import ts from "typescript"

const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL("../src/", import.meta.url))
const compiled = new Map()
const unused = () => { throw new Error("Unexpected external call in an offline checkout test") }

export function loadCheckout(entry, { stubs = {}, globals = {}, env = {} } = {}) {
  const cache = new Map()
  function load(base) {
    const path = [base, `${base}.ts`, `${base}.tsx`, resolve(base, "index.tsx")].find(candidate => existsSync(candidate) && statSync(candidate).isFile())
    if (!path) throw new Error(`Module not found: ${base}`)
    if (cache.has(path)) return cache.get(path)
    if (!compiled.has(path)) compiled.set(path, ts.transpileModule(readFileSync(path, "utf8"), { fileName: path, compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
    } }).outputText)
    const exports = {}
    cache.set(path, exports)
    runInNewContext(compiled.get(path), {
      exports, URL, URLSearchParams, Request, Response, AbortSignal, AbortController, fetch: unused,
      process: { env: { NEXT_PUBLIC_BASE_URL: "https://store.example", ...env } }, ...globals,
      require(name) {
        if (Object.hasOwn(stubs, name)) return stubs[name]
        if (name === "server-only") return {}
        if (name.startsWith("@lib/") || name.startsWith("@modules/")) return load(resolve(root, name.slice(1)))
        if (name.startsWith(".")) return load(resolve(dirname(path), name))
        return require(name)
      },
    })
    return exports
  }
  return load(resolve(root, entry))
}

export const alipay = "pp_alipay-sandbox_alipay-sandbox"
export const manual = "pp_system_default"
export const trade = "live_1234567890abcdef1234567890abcdef"
export const fullConfig = { enabled: true, configured: true, mode: "alipay_production", supported_currencies: ["cny", "usd"] }
export const methods = [{ id: alipay }, { id: manual }]
export function cashier(device, { amount = "72.50", reference = trade, returnUrl = "https://store.example/us/checkout/alipay-return" } = {}) {
  const mobile = device === "mobile"
  const query = new URLSearchParams({
    method: mobile ? "alipay.trade.wap.pay" : "alipay.trade.page.pay", sign_type: "RSA2", sign: "fixture-only",
    app_id: "2026000000000000", charset: "utf-8", return_url: returnUrl,
    biz_content: JSON.stringify({ out_trade_no: reference, total_amount: amount, seller_id: "2088000000000000", product_code: mobile ? "QUICK_WAP_WAY" : "FAST_INSTANT_TRADE_PAY" }),
  })
  return `https://openapi.alipay.com/gateway.do?${query}`
}
export function cartWith(data = {}) {
  return {
    id: "cart_owner", region_id: "reg_test", total: 10, currency_code: "usd", email: "buyer@example.test",
    shipping_address: { country_code: "us" }, billing_address: { country_code: "us" }, shipping_methods: [{ id: "sm_test" }],
    payment_collection: { id: "paycol_test", amount: 10, currency_code: "usd", payment_sessions: [{
      id: "payses_test", provider_id: alipay, status: "pending", amount: 10, currency_code: "usd",
      data: { mode: "alipay_production", session_id: "payses_test", cart_id: "cart_owner", out_trade_no: trade, amount: 10, currency_code: "usd", cny_amount: "72.50", exchange_rate: 7.25, pay_url: cashier("desktop"), wap_pay_url: cashier("mobile"), ...data },
    }] },
  }
}
