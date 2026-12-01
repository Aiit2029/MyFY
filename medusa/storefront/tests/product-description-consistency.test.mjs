import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { runInNewContext } from "node:vm"
import ts from "typescript"
import { productCopy, buildProductStructuredData } from "../src/lib/seo/product.ts"

const require = createRequire(import.meta.url)
const filename = new URL("../src/lib/data/products.ts", import.meta.url)
const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText
const handle = "torvella-round-ceiling-light-sculptural-disc-flush-mount-modern-natural-bedroom-lighting"
const companion = "Bulbs are not included and need to be purchased separately."
const description = `<table><tr><td><p><span>Light Source</span></p></td><td><p><span>Integrated LED</span></p></td></tr></table><h2>Your Buying Companion</h2><h3>${companion}</h3>`

async function loadProduct(product) {
  const exports = {}
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === "@lib/config") return { sdk: { client: { fetch: async () => ({ products: [product], count: 1 }) } } }
      if (name === "./regions") return { getRegion: async () => ({ id: "reg_us", currency_code: "usd" }) }
      if (name === "./cookies") return { getAuthHeaders: async () => ({}), getCacheOptions: async () => ({}) }
      if (name.startsWith("@lib/")) return require(`../src/lib/${name.slice(5)}.ts`)
      return require(name)
    },
  })
  const result = await exports.listProducts({ countryCode: "us", queryParams: { handle: product.handle } })
  return result.response.products[0]
}

test("Torvella data used by PDP and Markdown reconciles its actual light-source specification and Buying Companion", async () => {
  const original = { handle, title: "Torvella", description }
  const product = await loadProduct(original)
  assert.doesNotMatch(product.description, /Bulbs are not included/)
  assert.match(product.description, /Integrated LED light source is built in and included/)
  assert.match(product.description, /Your Buying Companion/)
  assert.equal(original.description, description)
})

test("Torvella SEO override and JSON-LD agree with the corrected description", async () => {
  const product = await loadProduct({ handle, title: "Torvella", description, metadata: { seo_description: companion } })
  assert.doesNotMatch(productCopy(product).description, /not included/)
  assert.doesNotMatch(buildProductStructuredData({ product, productUrl: "https://example.com/us/products/torvella" }).description, /not included/)
})

test("other products and Torvella without explicit light-source evidence retain their description", async () => {
  for (const product of [
    { handle: "other-integrated-led", description },
    { handle: "danish-design-pendant-light", description: "E27. Bulb is not included." },
    { handle, description: `<h2>Your Buying Companion</h2><p>${companion}</p>` },
    { handle, description: `<p>Our general integrated LED warranty</p><p>${companion}</p>` },
  ]) {
    assert.deepEqual(await loadProduct(product), product)
  }
})
