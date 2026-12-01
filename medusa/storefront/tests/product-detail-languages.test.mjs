import assert from "node:assert/strict"
import test from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { loadStudio } from "./site-studio-harness.mjs"

const sample = { id: "prod-1", title: "Stone lamp", handle: "stone-lamp", description: "Real description" }
const flagship = "danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room"
const link = props => createElement("a", props)
const noop = () => null
const shell = { "@modules/common/components/localized-client-link": { default: link }, "@modules/common/components/ui": { Heading: ({ level, ...props }) => createElement(level, props) } }

async function renderProduct(brand, language, overrides = {}) {
  const stubs = shell
  const info = loadStudio("modules/products/templates/product-info/index.tsx", { stubs }).default
  const tabs = loadStudio("modules/products/components/product-tabs/index.tsx", { stubs }).default
  const outer = { ...stubs, "@modules/products/templates/product-info": { default: info }, "@modules/products/components/product-tabs": { default: tabs }, "@modules/products/components/flagship-editorial": { default: () => "The verified North editorial" },
    "@lib/market/server": { getShopLanguage: async () => language }, "@themes": { getTheme: () => ({ id: `forlz-${brand}`, storeName: `Forlz ${brand === "north" ? "North" : "Craft"}` }) },
    "@lib/util/sanitize-description": { localMediaOrigins: () => [], hasDescriptionHtml: () => false }, "next/navigation": { notFound: () => { throw new Error("not found") } } }
  for (const name of ["image-gallery/variant-image-gallery", "product-actions", "product-onboarding-cta", "related-products"]) outer[`@modules/products/components/${name}`] = { default: noop }
  outer["@modules/skeletons/templates/skeleton-related-products"] = { default: noop }
  const Page = loadStudio("modules/products/templates/index.tsx", { stubs: outer }).default
  return renderToStaticMarkup(await Page({ product: { ...sample, ...overrides }, countryCode: "de", region: { currency_code: "eur" } }))
}

test("Craft gets its own name and real facts with translated navigation and accessible policy links", async () => {
  const german = await renderProduct("craft", "de", { material: "Porzellan", options: [{ title: "Finish", values: [{ value: "Olivgrün" }] }] })
  for (const actual of ["Forlz Craft", "Startseite", "Produktdetails", "Technische Daten", "Versand", "Porzellan", "Olivgrün", "/shipping", "/returns", "/warranty"]) assert.ok(german.includes(actual), actual)
  const chinese = await renderProduct("craft", "zh")
  for (const actual of ["首页", "商品详情", "商品规格", "配送", "退货", "保修", "Stone lamp", "Real description"]) assert.ok(chinese.includes(actual), actual)
  for (const result of [german, chinese]) assert.doesNotMatch(result, /Forlz North|Architectural Lighting|Architectural Metal|Worldwide|E27|\$50|support@forlz\.com/)
})

test("only the exact North flagship gets the verified materials, diameter, socket, wattage and native-language details", async () => {
  const north = await renderProduct("north", "zh", { handle: flagship })
  for (const actual of ["30 cm", "50 cm", "E27", "40 W", "铝", "材质"]) assert.ok(north.includes(actual), actual)
  assert.doesNotMatch(north, /The verified North editorial/)
  assert.match(await renderProduct("north", "en", { handle: flagship }), /The verified North editorial/)
  for (const result of [await renderProduct("craft", "en", { handle: flagship }), await renderProduct("north", "de", { handle: flagship + "-other" })]) assert.doesNotMatch(result, /The verified North editorial|E27|Spun Aluminum|110V|6-Month LED Warranty/)
})
