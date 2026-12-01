import { test } from "node:test"
import assert from "node:assert/strict"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { alipay, manual, trade, fullConfig, methods, cashier, cartWith, loadCheckout } from "./alipay-harness.mjs"

const navigation = step => ({
  useParams: () => ({ countryCode: "us" }), usePathname: () => "/us/checkout",
  useRouter: () => ({ push() {}, refresh() {} }), useSearchParams: () => new URLSearchParams({ step }),
})
const json = value => JSON.parse(JSON.stringify(value))
const wire = (language = "en", step = "payment") => ({
  "@lib/market/context": { useShopLanguage: () => language }, "next/navigation": navigation(step),
  "@modules/common/components/localized-client-link": ({ children, href }) => React.createElement("a", { href }, children),
  "@lib/data/cart": {},
})

function available(config, env, regionProviders = [...methods, { id: "pp_alipay_sandbox" }, { id: "pp_alipay_other" }]) {
  const requests = []
  const source = loadCheckout("lib/data/payment", { env, stubs: {
    "./cookies": { getAuthHeaders: async () => ({}), getCacheOptions: async () => ({}) },
    "@lib/config": { sdk: { client: { fetch: async (url, init) => {
      requests.push({ url, ...init })
      if (url === "/store/payment-providers") return { payment_providers: regionProviders }
      if (url !== "/store/myfy/alipay/config" || config instanceof Error) throw Error("Unavailable")
      return config
    } } } },
  } })
  return { list: source.listCartPaymentMethods, requests }
}

test("a paused store does not advertise a gateway or fall back to system payment", async () => {
  const { list, requests } = available(fullConfig, { MYFY_CHECKOUT_PAUSED: "true" })
  assert.deepEqual(json(await list("reg_test", "usd")), [])
  assert.equal(requests.length, 0)
})

test("region + current no-store production config + supported currency gate the canonical Alipay ID", async () => {
  const { list, requests } = available(fullConfig)
  assert.deepEqual(json(await list("reg_test", "usd")), methods)
  for (const url of ["/store/payment-providers", "/store/myfy/alipay/config"]) {
    assert.equal(requests.find(request => request.url === url)?.cache, "no-store")
  }
  assert.deepEqual(json(await list("reg_test", "eur")), [{ id: manual }])
  assert.deepEqual(json(await available(fullConfig, {}, [{ id: manual }]).list("reg_test", "usd")), [{ id: manual }])
})

test("disabled, partial, unreachable and nonproduction configs hide Alipay, not invoices", async () => {
  for (const config of [null, {}, new Error(), { ...fullConfig, enabled: false }, { ...fullConfig, configured: false }, { ...fullConfig, mode: "alipay_sandbox" }]) {
    assert.deepEqual(json(await available(config).list("reg_test", "usd")), [{ id: manual }])
  }
  for (const base of ["", "http://store.example", "https://store.example:8443", "https://user@store.example", "https://store.example/extra"]) {
    assert.deepEqual(json(await available(fullConfig, { NEXT_PUBLIC_BASE_URL: base }).list("reg_test", "usd")), [{ id: manual }])
  }
})

function mountButton(cart, { width = 1200, availablePaymentMethods = methods, prepared = cashier(width < 768 ? "mobile" : "desktop"), language = "en" } = {}) {
  const calls = { assigned: [], orders: [], preflight: [] }
  const component = loadCheckout("modules/checkout/components/payment-button", {
    stubs: { ...wire(language), react: { ...React, useState: initial => [initial, () => {}] }, "@lib/data/cart": {
      prepareAlipayRedirect: async (...args) => { calls.preflight.push(args); return prepared },
      placeOrder: async (...args) => { calls.orders.push(args) },
    } },
    globals: { window: { innerWidth: width, location: { assign: target => calls.assigned.push(target) } } },
  }).default
  const tree = component({ cart, availablePaymentMethods })
  const button = tree.props.children.find(child => child?.props?.["data-testid"] === "submit-order-button")
  return { calls, button, click: () => button.props.onClick(), html: renderToStaticMarkup(tree) }
}

test("only server-refreshed PC/WAP links for the reviewed CNY charge can leave checkout", async () => {
  for (const [width, device] of [[390, "mobile"], [1300, "desktop"]]) {
    const { calls, button, click, html } = mountButton(cartWith(), { width })
    assert.equal(Boolean(button.props.disabled), false)
    assert.match(html, /72\.50/)
    assert.match(html, /CNY/)
    await click()
    assert.equal(calls.preflight.length, 1)
    assert.deepEqual(calls.assigned, [cashier(device)])
    assert.equal(calls.orders.length, 0)
    for (const prepared of [null, "https://untrusted.example/", cashier(device, { amount: "99.00" })]) {
      const blocked = mountButton(cartWith(), { width, prepared })
      await blocked.click()
      assert.equal(blocked.calls.orders.length + blocked.calls.assigned.length, 0)
    }
  }
})

test("stale, malformed, redirected or ambiguously selected sessions never navigate or place an order", async () => {
  const bad = [
    cartWith({ mode: "alipay_sandbox" }), cartWith({ mode: "demo_simulator" }), cartWith({ mode: null }),
    cartWith({ out_trade_no: "ali_legacy" }), cartWith({ cny_amount: "0.00" }), cartWith({ cart_id: "cart_other" }),
    cartWith({ session_id: "payses_old" }), cartWith({ currency_code: "eur" }), cartWith({ amount: 11 }),
    cartWith({ pay_url: "https://example.test/" }), cartWith({ wap_pay_url: null }),
    cartWith({ wap_pay_url: cashier("mobile").replace("openapi.alipay.com", "openapi-sandbox.dl.alipaydev.com") }),
    cartWith({ pay_url: cashier("desktop").replace("openapi.alipay.com", "openapi.alipay.com.example") }),
    cartWith({ pay_url: cashier("desktop").replace("https:", "http:") }),
    cartWith({ pay_url: cashier("desktop").replace("/gateway.do?", "/different?") }),
    cartWith({ pay_url: cashier("desktop").replace("openapi.alipay.com", "user@openapi.alipay.com") }),
    cartWith({ pay_url: cashier("desktop") + "#extra" }), cartWith({ wap_pay_url: cashier("desktop") }),
    cartWith({ pay_url: cashier("desktop", { amount: "72.51" }) }),
    cartWith({ wap_pay_url: cashier("mobile", { reference: "live_ffffffffffffffffffffffffffffffff" }) }),
    cartWith({ pay_url: cashier("desktop", { returnUrl: "https://other.example/us/checkout/alipay-return" }) }),
  ]
  const changed = cartWith(); changed.total = 20; bad.push(changed)
  const collection = cartWith(); collection.payment_collection.currency_code = "eur"; bad.push(collection)
  const unknown = cartWith(); unknown.payment_collection.payment_sessions[0].provider_id = "pp_alipay_other"; bad.push(unknown)
  const ambiguous = cartWith(); ambiguous.payment_collection.payment_sessions.unshift({ id: "payses_man", provider_id: manual, status: "pending" }); bad.push(ambiguous)
  for (const cart of bad) {
    const { calls, button, click, html } = mountButton(cart)
    assert.ok(button.props.disabled)
    assert.doesNotMatch(html, /simulator|sandbox|ALIPAY_PRIVATE_KEY/i)
    await click()
    assert.equal(calls.preflight.length + calls.orders.length + calls.assigned.length, 0)
  }
  const disabled = mountButton(cartWith(), { availablePaymentMethods: [{ id: manual }] })
  await disabled.click()
  assert.equal(disabled.calls.preflight.length + disabled.calls.orders.length + disabled.calls.assigned.length, 0)
})

test("payment and review ask for a fresh explicit choice rather than quietly choosing an invoice", () => {
  const stale = cartWith({ mode: "demo_simulator" })
  for (const [componentPath, step] of [["payment", "payment"], ["review", "review"]]) {
    const Component = loadCheckout(`modules/checkout/components/${componentPath}`, { stubs: wire("en", step) }).default
    const html = renderToStaticMarkup(React.createElement(Component, { cart: stale, availablePaymentMethods: [{ id: manual }] }))
    assert.doesNotMatch(html, /simulator|sandbox|ALIPAY_PRIVATE_KEY/i)
    if (step === "payment") {
      assert.match(html, /aria-checked="false"/)
      assert.match(html, /<button[^>]*disabled=""[^>]*data-testid="submit-payment-button"/)
    } else {
      assert.match(html, /href="\/checkout\?step=payment"/)
      assert.doesNotMatch(html, /data-testid="submit-order-button"/)
    }
  }
})

test("the CNY payment instruction follows the buyer's language, not the delivery market", () => {
  assert.match(mountButton(cartWith(), { language: "zh" }).html, /支付/)
  assert.match(mountButton(cartWith(), { language: "de" }).html, /bezahlen/i)
})

function server(cart, settings = {}) {
  const calls = { reads: [], initialized: [], completed: [] }
  const cookies = { getCartId: async () => settings.cookie ?? "cart_owner", getAuthHeaders: async () => ({}), getCacheOptions: async () => ({}), getCacheTag: async () => "test" }
  const actions = loadCheckout("lib/data/cart", { env: settings.env, stubs: {
    "./cookies": cookies, "./locale-actions": {}, "./regions": {}, "next/navigation": {}, "next/cache": { revalidateTag() {} },
    "@lib/config": { sdk: { client: { fetch: async (url, init) => {
      calls.reads.push({ url, cache: init.cache })
      if (url === "/store/carts/cart_owner") return { cart }
      if (url === "/store/payment-providers") return { payment_providers: methods }
      if (url === "/store/myfy/alipay/config") return settings.config ?? fullConfig
      throw Error("Unexpected URL")
    } }, store: {
      payment: { initiatePaymentSession: async (trustedCart, body) => { calls.initialized.push({ id: trustedCart.id, body: json(body) }); return { payment_collection: settings.issued ?? cartWith().payment_collection } } },
      cart: { complete: async id => { calls.completed.push(id); return { type: "cart", cart } } },
    } } },
  } })
  return { ...actions, calls }
}

test("initiation accepts only a provider and country; derives the return and cart from server configuration", async () => {
  const service = server(cartWith({ mode: "outdated" }))
  assert.equal(await service.initiatePaymentSession(alipay, "us"), true)
  assert.deepEqual(service.calls.initialized, [{ id: "cart_owner", body: { provider_id: alipay, data: {
    cart_id: "cart_owner", country_code: "us", return_url: "https://store.example/us/checkout/alipay-return",
  } } }])
  assert.ok(service.calls.reads.some(entry => entry.url === "/store/carts/cart_owner" && entry.cache === "no-store"))
  const existing = server(cartWith())
  assert.equal(await existing.initiatePaymentSession(alipay, "us"), true)
  assert.equal(existing.calls.initialized.length, 0)
  const refusedIssue = server(cartWith({ mode: "stale" }), { issued: cartWith({ mode: "stale" }).payment_collection })
  assert.equal(await refusedIssue.initiatePaymentSession(alipay, "us"), false)
  for (const [choice, country, settings] of [[alipay, "https://other.example", {}], ["pp_alipay_other", "us", {}], [alipay, "us", { config: {} }], [alipay, "us", { cookie: "" }]]) {
    const refused = server(cartWith(), settings)
    await refused.initiatePaymentSession(choice, country).catch(() => {})
    assert.equal(refused.calls.initialized.length, 0)
  }
})

test("preflight rechecks availability, reference, CNY total and device against the cookie's fresh cart", async () => {
  const current = server(cartWith())
  assert.equal(await current.prepareAlipayRedirect(trade, "72.50", "us", "mobile"), cashier("mobile"))
  assert.equal(await current.prepareAlipayRedirect(trade, "72.51", "us", "desktop"), null)
  assert.equal(await current.prepareAlipayRedirect("live_ffffffffffffffffffffffffffffffff", "72.50", "us", "desktop"), null)
  assert.equal(await server(cartWith(), { config: {} }).prepareAlipayRedirect(trade, "72.50", "us", "desktop"), null)
})

test("the storefront completion action cannot complete Alipay, unknown, unavailable, or changed sessions", async () => {
  const blocked = server(cartWith())
  await blocked.placeOrder("payses_test").catch(() => {})
  assert.deepEqual(blocked.calls.completed, [])
  const invoice = cartWith(); Object.assign(invoice.payment_collection.payment_sessions[0], { provider_id: manual, data: {} })
  const current = server(invoice)
  await current.placeOrder("payses_previous").catch(() => {})
  assert.deepEqual(current.calls.completed, [])
  await current.placeOrder("payses_test").catch(() => {})
  assert.deepEqual(current.calls.completed, ["cart_owner"])
})

test("stale checkout actions cannot resume an invoice or redirect to a cashier after a pause", async () => {
  const env = { MYFY_CHECKOUT_PAUSED: "true" }
  const wallet = server(cartWith(), { env })
  assert.equal(await wallet.initiatePaymentSession(alipay, "us"), false)
  assert.equal(await wallet.prepareAlipayRedirect(trade, "72.50", "us", "desktop"), null)
  const invoice = cartWith()
  Object.assign(invoice.payment_collection.payment_sessions[0], { provider_id: manual, data: {} })
  const old = server(invoice, { env })
  await assert.rejects(old.placeOrder("payses_test"))
  assert.equal(await old.initiatePaymentSession(manual, "us"), false)
  assert.deepEqual(old.calls.completed, [])
})
