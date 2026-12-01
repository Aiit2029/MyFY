import assert from "node:assert/strict"
import test from "node:test"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { cartWith, loadCheckout } from "./alipay-harness.mjs"

const notices = { en: /not accepting (?:orders or )?payments/i, zh: /暂不接受付款|暂未开放收款/, de: /derzeit keine Zahlungen/i }
const unavailable = /Alipay|支付宝|Stripe|Visa|PayPal|Trade Invoice|System Provider/i
const env = { MYFY_CHECKOUT_PAUSED: "true" }
const link = ({ children, href }) => React.createElement("a", { href }, children)

test("product actions keep the add-to-cart control but do not offer Buy now during the pause", () => {
  const ProductActions = loadCheckout("modules/products/components/product-actions", { env, stubs: {
    "next/navigation": { useParams: () => ({ countryCode: "us" }), usePathname: () => "/us/products/lamp", useRouter: () => ({}) },
    "@lib/data/cart": {}, "@lib/market/context": { useShopLanguage: () => "en" },
    "@modules/common/components/localized-client-link": link, "../product-price": () => null, "./mobile-actions": () => null,
  } }).default
  const variant = { id: "variant_one", options: [], calculated_price: { currency_code: "usd", calculated_amount: 10, original_amount: 10 }, manage_inventory: false }
  const html = renderToStaticMarkup(React.createElement(ProductActions, { product: { id: "prod_one", variants: [variant] }, region: { currency_code: "usd" }, checkoutPaused: true }))
  assert.match(html, /data-testid="add-product-button"/)
  assert.match(html, notices.en)
  assert.doesNotMatch(html, /Buy now|buy-now-alipay-button|href="\/checkout/)
})

test("UCP never sends a buyer to pay while paused, but can still look up an already completed cart", async () => {
  const cart = { ...cartWith(), items: [] }, calls = []
  const { completeCheckout } = loadCheckout("lib/ucp/operations", { env, stubs: {
    "@lib/data/regions": {}, "@lib/util/server-cart": {}, "@lib/util/site": { getRequestOrigin: request => new URL(request.url).origin },
    "@lib/config": { sdk: { store: { cart: {
      retrieve: async () => ({ cart }), complete: async id => { calls.push(id); return { type: "order", order: { id: "order_existing" } } },
    } } } },
  } })
  const request = new Request("https://shop.example/ucp/v1/checkout-sessions/cart_owner/complete", { method: "POST" })
  const open = await completeCheckout(request, cart.id)
  assert.equal(open.body.continue_url, undefined)
  assert.equal(open.body.messages.some(message => message.code === "checkout_paused"), true)
  assert.deepEqual(calls, [])
  cart.completed_at = "2026-11-01"
  const existing = await completeCheckout(request, cart.id)
  assert.equal(existing.body.status, "completed")
  assert.equal(existing.body.order.id, "order_existing")
})

for (const [language, notice] of Object.entries(notices)) {
  for (const brand of ["North", "Craft"]) {
    const stubs = {
      "@themes": { getTheme: () => ({ id: `forlz-${brand.toLowerCase()}`, storeName: `Forlz ${brand}` }) },
      "@lib/market/server": { getShopLanguage: async () => language },
      "@modules/common/components/localized-client-link": link,
      "@lib/util/store-policies": {},
    }

    test(`${brand}/${language}: anonymous or resumed checkout explains the pause and keeps the cart accessible`, async () => {
      for (const cart of [null, cartWith()]) {
        const checkout = loadCheckout("app/[countryCode]/(checkout)/checkout/page", { env, stubs: { ...stubs,
          "@lib/data/checkout-cart": { retrieveCheckoutCart: async () => cart }, "@lib/data/customer": { retrieveCustomer: async () => null },
          "@modules/checkout/components/payment-wrapper": ({ children }) => children,
          "@modules/checkout/templates/checkout-form": () => React.createElement("form"), "@modules/checkout/templates/checkout-summary": () => null,
        } }).default
        const html = renderToStaticMarkup(await checkout())
        assert.match(html, notice)
        assert.match(html, /href="\/cart"/)
        assert.doesNotMatch(html, unavailable)
        assert.doesNotMatch(html, /<form|submit-order-button/)
      }
    })

    test(`${brand}/${language}: the public payment policy publishes the current status, not a payment promise`, async () => {
      const policy = loadCheckout("app/[countryCode]/(main)/payment-method/page", { env, stubs })
      const page = await policy.default()
      const html = renderToStaticMarkup(page.type.constructor.name === "AsyncFunction" ? await page.type(page.props) : page)
      assert.match(html, notice)
      assert.doesNotMatch(html, unavailable)
      const metadata = policy.generateMetadata ? await policy.generateMetadata() : policy.metadata
      assert.doesNotMatch(JSON.stringify(metadata), unavailable)
    })
  }
}
