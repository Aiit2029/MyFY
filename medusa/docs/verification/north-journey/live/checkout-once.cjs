const fs = require("node:fs")
const path = require("node:path")
const { createRequire } = require("node:module")
const localRequire = createRequire(path.resolve(__dirname, "../../../../storefront/package.json"))
const { chromium, expect } = localRequire("@playwright/test")

const origin = "https://north.forlz.com"
const productPath = "/us/products/danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room"
const sandboxHosts = new Set(["openapi-sandbox.dl.alipaydev.com", "cashier-sandbox.dl.alipaydev.com", "unitradeprod-sandbox.dl.alipaydev.com"])
const outputPath = path.join(__dirname, "checkout-result.json")
const lockPath = path.join(__dirname, "checkout-started.lock")

function extractSandboxUrl(body) {
  const text = body.replace(/\\u0026/gi, "&").replace(/\\u002f/gi, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\\"/g, '"')
  for (const match of text.matchAll(/https:\/\/openapi-sandbox\.dl\.alipaydev\.com\/gateway\.do\?[^"\s<>\\]+/g)) {
    let candidate
    try { candidate = new URL(match[0]) } catch { continue }
    if (candidate.protocol !== "https:" || candidate.hostname !== "openapi-sandbox.dl.alipaydev.com" || candidate.port || candidate.username || candidate.password || candidate.pathname !== "/gateway.do") continue
    if (candidate.searchParams.get("method") !== "alipay.trade.page.pay" || !candidate.searchParams.get("sign")) continue
    return candidate.href
  }
  return null
}

function deliveryState(options, enabled) {
  const testCount = options.filter(option => /\bTEST\b/i.test(option.text)).length
  const selected = options.filter(option => option.checked)
  return {
    testCount,
    preserveDefault: enabled && selected.length === 1 && !/pick up|\bTEST\b/i.test(selected[0].text),
  }
}

async function run(options = {}) {
  if (!process.argv.includes("--run-once")) {
    console.log("Prepared only. Requires explicit operator authorization and --run-once. No browser or network started.")
    return
  }
  const activeLock = options.finalResume ? path.join(__dirname, "checkout-final-resume-started.lock") : options.resume ? path.join(__dirname, "checkout-resume-started.lock") : lockPath
  const activeOutput = options.finalResume ? path.join(__dirname, "checkout-final-resume-result.json") : options.resume ? path.join(__dirname, "checkout-resume-result.json") : outputPath
  fs.writeFileSync(activeLock, "One attempt reserved; do not rerun or remove without review.\n", { flag: "wx" })
  const result = { startedAt: new Date().toISOString(), status: "incomplete", stage: "launch", checks: {}, blockedRequests: 0, requests: [] }
  const checkpoint = () => { fs.writeFileSync(activeOutput, JSON.stringify(result, null, 2) + "\n"); console.log(JSON.stringify({ stage: result.stage, checks: result.checks, blockedRequests: result.blockedRequests })) }
  let browser
  let page
  let mutationCount = 0
  let permittedAction = null
  let sandboxPhase = false
  let signedUrl = null
  try {
    browser = await chromium.launch({ channel: "chrome", headless: true })
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: "block" })
    page = await context.newPage()
    page.setDefaultTimeout(40000)
    await context.route("**/*", route => {
      const request = route.request()
      const url = new URL(request.url())
      const readOnly = ["GET", "HEAD"].includes(request.method())
      const forbidden = /\/(?:complete|orders?|auth|login|register)(?:\/|$)|alipay-return|\/alipay\/(?:notify|verify)/i.test(url.pathname)
      let allowed = !forbidden
      if (sandboxPhase) {
        allowed = allowed && request.method() === "GET" && url.protocol === "https:" && sandboxHosts.has(url.hostname) && !url.port
      } else if (!readOnly) {
        const nextAction = permittedAction === url.pathname && Boolean(request.headers()["next-action"])
        const nativeAdd = options.resume && result.stage === "add-one-item" && permittedAction && url.pathname === "/us/cart/add"
        allowed = allowed && url.origin === origin && request.method() === "POST" && (nextAction || nativeAdd)
        if (allowed) { permittedAction = null; mutationCount++ }
      } else if (/alipay|alipaydev/i.test(url.hostname)) {
        allowed = false
      }
      if (!readOnly || !allowed) { result.requests.push({ stage: result.stage, method: request.method(), kind: url.origin === origin ? url.pathname === "/us/cart/add" ? "native-cart-add" : url.pathname.includes("/checkout") ? "checkout-action" : url.pathname.includes("/products/") ? "product-action" : "other-store-request" : sandboxHosts.has(url.hostname) ? "sandbox-request" : "other-origin", nextAction: Boolean(request.headers()["next-action"]), allowed: Boolean(allowed) }); checkpoint() }
      if (!allowed) {
        result.blockedRequests++
        return route.abort()
      }
      return route.continue()
    })
    page.on("response", response => {
      if (result.stage !== "issue-sandbox-session" || new URL(response.url()).origin !== origin) return
      void (async () => {
        const type = response.headers()["content-type"] || ""
        if (!/text\/|json|octet-stream/i.test(type) && type) return
        const candidate = extractSandboxUrl(await response.text())
        if (candidate && !sandboxPhase) signedUrl = candidate
      })().catch(() => {})
    })
    const action = async (stage, locator) => {
      result.stage = stage
      checkpoint()
      permittedAction = new URL(page.url()).pathname
      await locator.click()
    }
    result.stage = "product"
    await page.goto(origin + productPath, { waitUntil: "domcontentloaded" })
    if (options.resume) {
      result.stage = "verify-hydration"
      await page.getByTestId("ai-assistant-toggle").click()
      await expect(page.getByTestId("ai-assistant-panel")).toBeVisible()
      await page.getByRole("button", { name: "Close AI assistant" }).click()
      await expect(page.getByTestId("ai-assistant-toggle")).toBeVisible()
      result.checks.hydrationInteraction = true
      checkpoint()
    }
    await expect(page.getByTestId("add-product-button")).toBeEnabled()
    await action("add-one-item", page.getByTestId("add-product-button"))
    await expect.poll(async () => (await page.getByTestId("added-to-cart-toast").isVisible()) || new URL(page.url()).pathname === "/us/cart", { timeout: 40000 }).toBe(true)
    result.checks.singleAdd = true
    checkpoint()
    permittedAction = null
    await page.goto(origin + "/us/cart", { waitUntil: "domcontentloaded" })
    await expect(page.getByTestId("checkout-button")).toHaveAttribute("href", /step=address/)
    await page.getByTestId("checkout-button").click()
    await expect(page.getByTestId("shipping-email-input")).toBeVisible()
    result.checks.freshCheckoutStartsAtAddress = true
    checkpoint()
    for (const [testId, value] of [
      ["shipping-first-name-input", "Fictional"], ["shipping-last-name-input", "QA"],
      ["shipping-address-input", "123 Example Test Lane"], ["shipping-postal-code-input", "10001"],
      ["shipping-city-input", "New York"], ["shipping-province-input", "NY"],
      ["shipping-email-input", "north-checkout-qa@example.com"],
    ]) await page.getByTestId(testId).fill(value)
    await page.getByTestId("shipping-country-select").selectOption("us")
    await expect(page.getByTestId("billing-address-checkbox")).toBeChecked()
    await action("save-fictional-address", page.getByTestId("submit-address-button"))
    const deliveryButton = page.getByTestId("submit-delivery-option-button")
    await expect(deliveryButton).toBeVisible()
    const shippingOptions = await page.getByTestId("delivery-option-radio").evaluateAll(elements => elements.map(element => ({ text: element.textContent || "", checked: element.getAttribute("aria-checked") === "true" })))
    const delivery = deliveryState(shippingOptions, await deliveryButton.isEnabled())
    result.checks.testShippingOptionCount = delivery.testCount
    if (delivery.testCount) throw new Error("Test shipping option visible")
    if (delivery.preserveDefault) {
      result.checks.defaultShippingPreserved = true
    } else {
      await expect(deliveryButton).toBeDisabled()
      await expect(deliveryButton).toHaveAttribute("aria-describedby", "delivery-method-help")
      await expect(page.locator("#delivery-method-help")).toBeVisible()
      result.checks.deliveryDisabledHint = true
      const shipping = page.getByTestId("delivery-option-radio").filter({ hasNotText: /pick up|\bTEST\b/i }).first()
      await action("select-shipping", shipping)
      await expect(deliveryButton).toBeEnabled()
    }
    permittedAction = null
    result.stage = "delivery-complete"
    checkpoint()
    await page.getByTestId("submit-delivery-option-button").click()
    const alipay = page.getByRole("radio").filter({ hasText: /Alipay/ }).first()
    await alipay.click()
    await expect(alipay).toHaveAttribute("aria-checked", "true")
    result.checks.alipaySelected = true
    checkpoint()
    await action("issue-sandbox-session", page.getByTestId("submit-payment-button"))
    await expect(page.getByTestId("submit-order-button")).toBeVisible()
    permittedAction = null
    await expect.poll(() => Boolean(signedUrl), { timeout: 20000 }).toBe(true)
    result.checks.signedSandboxUrlValidated = Boolean(signedUrl)
    result.checks.finalOrderButtonNeverClicked = true
    checkpoint()
    sandboxPhase = true
    result.stage = "sandbox-get-only"
    const response = await page.goto(signedUrl, { waitUntil: "domcontentloaded", timeout: 40000 })
    signedUrl = null
    const finalUrl = new URL(page.url())
    result.sandboxHost = sandboxHosts.has(finalUrl.hostname) ? finalUrl.hostname : "blocked-unlisted-host"
    result.sandboxHttpStatus = response?.status() ?? null
    const text = await page.locator("body").innerText({ timeout: 10000 })
    const failed = (response?.status() ?? 500) >= 400 || /错误|异常|失败|不存在|invalid|error|failed|服务不可用/i.test(text)
    const cashier = /收银台|扫码支付|付款码|支付宝支付|cashier|scan.*(?:pay|code)/i.test(text)
    result.status = failed ? "sandbox-explicit-failure" : cashier ? "sandbox-cashier-visible-no-payment" : "sandbox-page-unconfirmed"
  } catch (error) {
    result.status = "stopped-at-stage"
    result.failureClass = error?.name === "TimeoutError" ? "page-timeout" : error?.name === "ReferenceError" ? "script-reference-error" : /Test shipping/.test(error?.message || "") ? "test-shipping-visible" : "assertion-or-page-error"
  } finally {
    signedUrl = null
    permittedAction = null
    const retain = options.resume && result.status === "stopped-at-stage" && (mutationCount > 0 || options.finalResume) && browser?.isConnected()
    result.contextRetained = Boolean(retain)
    fs.writeFileSync(activeOutput, JSON.stringify(result, null, 2) + "\n")
    console.log(JSON.stringify(result, null, 2))
    if (retain) {
      const readline = require("node:readline").createInterface({ input: process.stdin })
      const keepAlive = setInterval(() => {}, 10000)
      readline.on("line", async command => {
        if (command === "inspect") {
          const state = { checkoutVisible: await page.getByTestId("submit-address-button").isVisible().catch(() => false), deliveryVisible: await page.getByTestId("submit-delivery-option-button").isVisible().catch(() => false), paymentVisible: await page.getByTestId("submit-payment-button").isVisible().catch(() => false), reviewVisible: await page.getByTestId("submit-order-button").isVisible().catch(() => false), cartVisible: await page.getByTestId("checkout-button").isVisible().catch(() => false) }
          console.log(JSON.stringify(state))
        }
        if (command === "close") { clearInterval(keepAlive); readline.close(); await browser.close() }
      })
    } else await browser?.close().catch(() => {})
  }
}

module.exports = { extractSandboxUrl, deliveryState, run }
if (require.main === module) run().catch(() => { console.error("Not started: attempt lock or local setup prevented execution."); process.exitCode = 1 })
