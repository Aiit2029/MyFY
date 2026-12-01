import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import ts from "typescript"

const require = createRequire(import.meta.url)
const link = (props) => createElement("a", props)
const skip = () => null
const product = { id: "lamp", handle: "lamp-fixture", title: "Example lamp" }

function load(path, theme, stubs = {}) {
  return loadFile(new URL(`../src/modules/${path}`, import.meta.url), theme, stubs).default
}

function loadFile(file, theme, stubs) {
  const source = readFileSync(file, "utf8")
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  })
  const dependencies = {
    "@themes": { getTheme: () => ({ id: theme, storeName: theme === "forlz-craft" ? "Forlz Craft" : "Forlz North" }) },
    "@lib/market/server": { getShopLanguage: async () => "en" },
    "@lib/market/labels": { label: (_, value) => value },
    "@lib/market/preferences": { languageTags: { en: "en-US" } },
    "@modules/common/components/localized-client-link": { default: link },
    ...stubs,
  }
  const exports = {}
  runInNewContext(outputText, {
    exports, URLSearchParams,
    require(name) {
      if (Object.hasOwn(dependencies, name)) return dependencies[name]
      if (name.endsWith(".module.css")) return { default: new Proxy({}, { get: (_, key) => String(key) }) }
      if (name.startsWith("@lib/util/")) return loadFile(new URL(`../src/${name.slice(1)}.ts`, import.meta.url), theme, stubs)
      if (name.startsWith(".")) return loadFile(new URL(name.endsWith(".ts") ? name : `${name}.ts`, file), theme, stubs)
      return require(name)
    },
  })
  return exports
}

test("North catalog exposes each active facet and sort as a navigable URL without leaking into Craft", async () => {
  const render = async (theme) => {
    const Store = load("store/templates/index.tsx", theme, {
      "./paginated-products": { default: skip },
      "@modules/store/components/refinement-list": { default: skip },
      "@modules/search/components/search-form": { default: skip },
    })
    return renderToStaticMarkup(await Store({
      countryCode: "us", sortBy: "title", page: 4, category: "pendant", priceBand: "under100",
    }))
  }
  const north = await render("forlz-north")
  const current = [...north.matchAll(/<a\b([^>]+)>([^<]+)<\/a>/g)]
    .filter(([, attrs]) => /aria-current="true"/.test(attrs)).map(([, , label]) => label)
  assert.deepEqual(current, ["Pendant Lights", "Under $100", "Title"])
  assert.match(north, /href="\/store\?category=wall&amp;price=under100&amp;sortBy=title"/)
  assert.doesNotMatch(north, /Forlz North Catalog|page=4/)
  const craft = await render("forlz-craft")
  assert.match(craft, /Forlz Craft Catalog/)
  assert.doesNotMatch(craft, /Forlz North/)
  assert.doesNotMatch(craft, /aria-current="true"/)
})

test("North product information is headed by the real name; missing material and collection are not invented", () => {
  const render = (fixture, north = true) => {
    const Info = load("products/templates/product-info/index.tsx", north ? "forlz-north" : "forlz-craft", {
      "@modules/common/components/ui": { Heading: ({ level, ...props }) => createElement(level, props) },
    })
    return renderToStaticMarkup(createElement(Info, { product: fixture, isNorth: north, brand: north ? "Forlz North" : "Forlz Craft", locale: "en" }))
  }
  assert.match(render(product), /<h1[^>]*data-testid="product-title"[^>]*>Example lamp<\/h1>/)
  assert.doesNotMatch(render(product), /Architectural Lighting|Forlz North|Material|<dl/)
  const actual = render({ ...product, material: "Porcelain", collection: { handle: "at-home", title: "At home" } })
  assert.match(actual, /Porcelain/)
  assert.match(actual, /href="\/collections\/at-home"/)
  assert.match(render(product, false), /Forlz Craft/)
  assert.doesNotMatch(render(product, false), /Architectural Lighting|Forlz North|Layora/)
})

const variant = (amount, currency = "eur", original = amount, type = "default") => ({
  calculated_price: { calculated_amount: amount, currency_code: currency, original_amount: original, calculated_price: { price_list_type: type } },
})

async function renderCard(theme, variants, currency = "eur") {
    const mockUi = { Text: ({ as = "p", ...props }) => createElement(as, props), clx: () => "" }
    const Price = load("products/components/product-preview/price.tsx", theme, {
      "@modules/common/components/ui": mockUi,
    })
    const Card = load("products/components/product-preview/index.tsx", theme, {
      "@lib/util/image-alt": { imageAlt: () => product.title },
      "@modules/common/icons/placeholder-image": { default: skip },
      "next/image": { default: skip },
      "./price": { default: Price },
    })
    return renderToStaticMarkup(await Card({ product: { ...product, variants }, region: { currency_code: currency } }))
}

test("North product cards keep the catalog amount, original price, product URL and a truthful range/unknown state", async () => {
  const sale = variant(120, "eur", 145, "sale")
  const range = await renderCard("forlz-north", [sale, variant(150)])
  assert.match(range, /href="\/products\/lamp-fixture"/)
  assert.match(range, />From</)
  assert.match(range, /Original price:.*€145\.00/)
  assert.match(range, /Sale price:.*€120\.00/)
  assert.doesNotMatch(await renderCard("forlz-north", [sale, sale]), />From</)
  assert.match(await renderCard("forlz-north", []), /Price unavailable/)
  assert.doesNotMatch(await renderCard("forlz-craft", [sale, variant(150)]), /From|Sale price:|Price unavailable/)
})

test("North cards keep a genuine zero including a full discount and skip missing or foreign amounts", async () => {
  const free = await renderCard("forlz-north", [variant(null), variant(0, "USD", 15, "sale"), variant(29, "usd")], "usd")
  assert.match(free, /Sale price:.*\$0\.00/)
  assert.match(free, /Original price:.*\$15\.00/)
  assert.match(free, />From</)
  const fixed = await renderCard("forlz-north", [variant(null), variant(1, "usd"), variant(29), variant(-5), variant(NaN), variant(Infinity)])
  assert.match(fixed, /€29\.00/)
  assert.doesNotMatch(fixed, />From<|Price unavailable/)
  assert.match(await renderCard("forlz-north", [variant(null), variant(3, "usd")]), /Price unavailable/)
  assert.match(await renderCard("forlz-craft", [variant(0)]), /€0\.00/)
  assert.match(await renderCard("forlz-craft", [variant(3, "usd")]), /Price unavailable/)
})

test("North's under-100 facet includes the displayed free and valid regional prices, never missing prices", async () => {
  const fixtures = [["free", [variant(0)]], ["partial", [variant(null), variant(45)]], ["missing", [variant(null)]], ["foreign", [variant(3, "usd"), variant(120)]]]
  const products = fixtures.map(([title, variants]) => ({ ...product, id: title, title, variants }))
  const Page = load("store/templates/paginated-products.tsx", "forlz-north", {
    "@lib/data/regions": { getRegion: async () => ({ currency_code: "eur" }) },
    "@lib/data/products": { listProductsWithSort: async () => ({ response: { products, count: products.length } }) },
    "@modules/products/components/product-preview": { default: ({ product }) => product.title },
    "@modules/store/components/pagination": { Pagination: skip },
  })
  const result = renderToStaticMarkup(await Page({ page: 1, countryCode: "fr", priceBand: "under100", northCatalog: true }))
  assert.match(result, />free</)
  assert.match(result, />partial</)
  assert.doesNotMatch(result, />foreign<|>missing</)
})

test("North's table category includes table lights and sculptures, not the 'table' in Adjustable", async () => {
  const products = [
    { id: "ceiling", title: "Fluxo Adjustable Multi Head Ceiling Lamp", handle: "fluxo-adjustable-multi-head-ceiling-lamp" },
    { id: "lamp", title: "Orra Geometric Table Light", handle: "small-orra-glass-table-lamp-baya" },
    { id: "object", title: "Floxo Lazy Dog Sculpture", handle: "lazy-dog-sculpture-geometric-iron-design" },
  ]
  const Page = load("store/templates/paginated-products.tsx", "forlz-north", {
    "@lib/data/regions": { getRegion: async () => ({ currency_code: "usd" }) },
    "@lib/data/products": { listProductsWithSort: async () => ({ response: { products, count: products.length } }) },
    "@modules/products/components/product-preview": { default: ({ product }) => product.title },
    "@modules/store/components/pagination": { Pagination: skip },
  })
  const render = async (category) => renderToStaticMarkup(await Page({ page: 1, countryCode: "us", category, northCatalog: true }))
  const tables = await render("table")
  assert.doesNotMatch(tables, /Fluxo Adjustable/)
  assert.match(tables, /Orra Geometric Table Light/)
  assert.match(tables, /Floxo Lazy Dog Sculpture/)
  assert.match(await render("ceiling"), /Fluxo Adjustable/)
})
