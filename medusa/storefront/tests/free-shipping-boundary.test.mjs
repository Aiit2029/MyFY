import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { runInNewContext } from "node:vm"
import ts from "typescript"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"

const require = createRequire(import.meta.url)
const source = readFileSync(new URL("../src/modules/shipping/components/free-shipping-price-nudge/index.tsx", import.meta.url), "utf8")
const compiled = ts.transpileModule(source, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
}).outputText
const exports = {}
runInNewContext(compiled, {
  exports,
  require(name) {
    if (name === "@lib/util/money") return { convertToLocale: ({ amount }) => `$${amount.toFixed(2)}` }
    if (name === "@medusajs/icons") return { CheckCircleSolid: () => null, XMark: () => null }
    if (name === "@modules/common/components/localized-client-link") return { __esModule: true, default: "a" }
    if (name === "@modules/common/components/ui") return { Button: "button", clx: require("clsx").clsx }
    return require(name)
  },
})

for (const operator of ["gte", "lte"]) {
  for (const amount of [49.99, 50, 50.01]) {
    test(`${operator} 50 renders correct free-shipping state at ${amount}`, () => {
      const html = renderToStaticMarkup(React.createElement(exports.default, {
        cart: { currency_code: "usd", item_total: amount },
        shippingOptions: [{ id: "shipping_fixture", calculated_price: {}, prices: [{ amount: 0, currency_code: "usd", price_rules: [{ attribute: "item_total", operator, value: "50" }] }] }],
      }))
      const reached = operator === "gte" ? amount >= 50 : amount <= 50
      assert.equal(html.includes("Free Shipping unlocked!"), reached)
      assert.equal(html.includes("Unlock Free Shipping"), !reached)
    })
  }
}
