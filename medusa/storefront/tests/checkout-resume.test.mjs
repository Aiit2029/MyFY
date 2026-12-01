import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { runInNewContext } from "node:vm"
import ts from "typescript"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { cartWith, cashier, methods } from "./alipay-harness.mjs"

const require = createRequire(import.meta.url)
const sourceRoot = fileURLToPath(new URL("../src/", import.meta.url))

function loadComponent(relativePath, overrides = {}, globals = {}) {
  const cache = new Map()
  const defaults = {
    "next/navigation": {
      useParams: () => ({ countryCode: "us" }),
      usePathname: () => "/us/checkout",
      useRouter: () => ({ push: () => {} }),
      useSearchParams: () => new URLSearchParams("step=payment"),
    },
    "@lib/data/cart": {
      placeOrder: () => { throw new Error("No order creation permitted in this test") },
      initiatePaymentSession: () => { throw new Error("No payment API permitted in this test") },
    },
    "@modules/common/components/cart-totals": { __esModule: true, default: () => null },
    "@modules/checkout/components/discount-code": { __esModule: true, default: () => null },
    "@modules/common/components/localized-client-link": {
      __esModule: true,
      default: ({ children, href, ...props }) => React.createElement("a", { ...props, href: `/us${href}` }, children),
    },
    ...overrides,
  }
  function load(filename) {
    const path = [filename, `${filename}.tsx`, `${filename}.ts`, resolve(filename, "index.tsx")].find((candidate) => existsSync(candidate) && statSync(candidate).isFile())
    if (!path) throw new Error(`Cannot resolve ${filename}`)
    if (cache.has(path)) return cache.get(path)
    const exports = {}
    cache.set(path, exports)
    const compiled = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText
    runInNewContext(compiled, {
      exports, process, URLSearchParams, ...globals,
      require(name) {
        if (Object.hasOwn(defaults, name)) return defaults[name]
        if (name.startsWith("@lib/") || name.startsWith("@modules/")) return load(resolve(sourceRoot, name.slice(1)))
        if (name.startsWith(".")) return load(resolve(dirname(path), name))
        return require(name)
      },
    })
    return exports
  }
  return load(resolve(sourceRoot, relativePath)).default
}

const Summary = loadComponent("modules/cart/templates/summary")
const Payment = loadComponent("modules/checkout/components/payment")
const PaymentButton = loadComponent("modules/checkout/components/payment-button")
const Shipping = loadComponent("modules/checkout/components/shipping", {
  "next/navigation": {
    usePathname: () => "/us/checkout",
    useRouter: () => ({ push: () => {} }),
    useSearchParams: () => new URLSearchParams("step=delivery"),
  },
  "@lib/data/fulfillment": {
    calculatePriceForShippingOption: () => { throw new Error("No shipping API permitted in this test") },
  },
})
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props))
const address = { address_1: "100 Test Street", country_code: "us" }
const readyCart = {
  id: "cart_test", email: "test@example.com", shipping_address: address, billing_address: address,
  shipping_methods: [{ id: "shipping_test" }],
  payment_collection: { payment_sessions: [{ id: "payses_invoice", provider_id: "pp_system_default", status: "pending", data: {} }] },
}

for (const [name, cart, step] of [
  ["new customer", {}, "address"],
  ["address without email", { shipping_address: address }, "address"],
  ["saved address without loaded shipping methods", { shipping_address: address, email: "test@example.com" }, "delivery"],
  ["saved address without selected shipping", { shipping_address: address, email: "test@example.com", shipping_methods: [] }, "delivery"],
  ["completed shipping", readyCart, "payment"],
]) {
  test(`cart resumes ${name} at ${step} and names the destination`, () => {
    const html = render(Summary, { cart })
    assert.match(html, new RegExp(`href="/us/checkout\\?step=${step}"`))
    assert.match(html, new RegExp(`Continue to ${step === "address" ? "address" : step === "delivery" ? "delivery" : "payment"}`, "i"))
    if (step !== "address") assert.match(html, /address.*(?:edit|change)|(?:edit|change).*address/i)
  })
}

test("payment selection exposes the Invoice badge as text", () => {
  const html = render(Payment, { cart: readyCart, availablePaymentMethods: [{ id: "pp_system_default" }] })
  assert.match(html, />Invoice<\/span>/)
  assert.match(html, /Manual \/ Trade Invoice Checkout/)
})

test("a paused cart keeps its contents but offers no checkout action", () => {
  const html = render(Summary, { cart: readyCart, checkoutPaused: true })
  assert.match(html, /not accepting (?:orders or )?payments/i)
  assert.doesNotMatch(html, /href="[^"]*\/checkout|data-testid="checkout-button"/)
})

test("no payment methods explains the disabled review button accessibly", () => {
  const html = render(Payment, { cart: {}, availablePaymentMethods: [] })
  assert.match(html, /aria-describedby="payment-method-help"/)
  assert.match(html, /id="payment-method-help"[^>]*>[^<]*payment method/i)
  assert.match(html, /<button[^>]*disabled=""[^>]*data-testid="submit-payment-button"/)
})

test("incomplete checkout explains why final payment is disabled", () => {
  const html = render(PaymentButton, { cart: {}, availablePaymentMethods: [] })
  assert.match(html, /aria-describedby="payment-readiness-help"/)
  assert.match(html, /id="payment-readiness-help"[^>]*>[^<]*address[^<]*delivery[^<]*payment/i)
  assert.match(html, /<button[^>]*disabled=""/)
})

test("complete checkout keeps the payment button enabled", () => {
  const html = render(PaymentButton, { cart: readyCart, availablePaymentMethods: [{ id: "pp_system_default" }] })
  assert.doesNotMatch(html, /disabled=""|payment-readiness-help/)
})

test("delivery without a selection links its disabled button to the existing explanation", () => {
  const html = render(Shipping, { cart: { ...readyCart, shipping_methods: [] }, availableShippingMethods: [] })
  assert.match(html, /id="delivery-method-help"[^>]*>Select a shipping method above to continue to payment\./)
  assert.match(html, /<button[^>]*disabled=""[^>]*aria-describedby="delivery-method-help"[^>]*data-testid="submit-delivery-option-button"/)
})

test("delivery with a selected method enables continuation without a stale explanation", () => {
  const html = render(Shipping, { cart: readyCart, availableShippingMethods: [] })
  assert.match(html, /data-testid="submit-delivery-option-button"/)
  assert.doesNotMatch(html, /disabled=""|delivery-method-help|Select a shipping method above/)
})

for (const [width, device] of [[390, "mobile"], [1440, "desktop"]]) {
  test(`Alipay redirect retains the selected target at width ${width} without creating an order`, async () => {
    let destination, orders = 0
    const CheckoutButton = loadComponent("modules/checkout/components/payment-button", {
      react: { ...React, useState: (initial) => [initial, () => {}] },
      "@lib/market/context": { useShopLanguage: () => "en" },
      "@lib/data/cart": { prepareAlipayRedirect: async () => cashier(device), placeOrder: () => { orders++ } },
    }, { URL, process: { env: { NEXT_PUBLIC_BASE_URL: "https://store.example" } }, window: { innerWidth: width, location: {
      assign(url) { destination = url },
    } } })
    const tree = CheckoutButton({ cart: cartWith(), availablePaymentMethods: methods })
    await tree.props.children[0].props.onClick()
    assert.equal(destination, cashier(device))
    assert.equal(orders, 0)
  })
}
