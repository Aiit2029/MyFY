import assert from "node:assert/strict"
import test from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { defaults, fixture, loadStudio } from "./site-studio-harness.mjs"

const catalog = { available: true, currency: "EUR", categories: [{ name: "Keramik", href: "/categories/keramik" }], items: [
  { id: "p1", title: "Leseleuchte", href: "/products/reading-lamp", image: null, amount: 0, varies: true },
  { id: "p2", title: "Wandleuchte", href: "/products/wall-lamp", image: null, amount: null, varies: false },
] }
const region = { id: "reg_de", currency_code: "eur" }
const params = { params: Promise.resolve({ countryCode: "de" }), searchParams: Promise.resolve({ lang: "de" }) }
const img = ({ src, alt }) => createElement("img", { src, alt })
const render = component => renderToStaticMarkup(component)
const visual = () => loadStudio("modules/site-studio/home.tsx", { stubs: { "next/image": { default: img } } }).default
const slots = { "@modules/common/components/localized-client-link": { default: ({ href, children }) => createElement("a", { href }, children) },
  "@modules/home/components/hero": { default: () => "Existing brand hero" }, "@modules/home/components/north-edition": { default: () => "Existing North edition" },
  "@modules/products/components/product-preview": { default: ({ product }) => product.title + ":" + (product.variants?.map(variant => variant.calculated_price?.currency_code).join(",") ?? "") }, "next/image": { default: img },
}

test("the shared view renders saved order, native language, accent, real region prices and country-local links", () => {
  const design = fixture(); design.sections = ["collection", "categories", "guide", "hero"]
  design.navigation = [{ href: "/faq", labels: { en: "Questions", zh: "答疑", de: "Fragen zur Bestellung" } }]
  const output = render(createElement(visual(), { design, site: "north", locale: "de", countryCode: "de", catalog }))
  assert.match(output, /lang="de"/); assert.match(output, /#96442e/)
  assert.ok(output.indexOf(design.copy.de.collectionTitle) < output.indexOf("Keramik")); assert.ok(output.indexOf("Keramik") < output.indexOf(design.copy.de.title))
  for (const path of ["/de/products/reading-lamp", "/de/categories/keramik", "/de/faq", "/de/store"]) assert.ok(output.includes(`href="${path}"`))
  assert.match(output, /Fragen zur Bestellung/); assert.match(output, /Leseleuchte/); assert.match(output, /0,00\s*€/); assert.match(output, /Preis nicht verfügbar/)
  assert.doesNotMatch(output, /\$|Light for long dinners|Before you order/)
})

test("preview uses the actual view and content without any actionable links, purchase forms or fake results", () => {
  const Home = visual()
  for (const site of ["north", "craft"]) {
    const props = { site, design: defaults[site], locale: "zh", countryCode: "de", catalog }
    const live = render(createElement(Home, props)); const preview = render(createElement(Home, { ...props, preview: true }))
    assert.match(live, /<a\s/); assert.doesNotMatch(preview, /<a\s|<form\b|<button\b|<input\b|href="\/de\//)
    for (const value of [defaults[site].copy.zh.title, defaults[site].copy.zh.cta, "Leseleuchte", "Wandleuchte"]) assert.ok(live.includes(value) && preview.includes(value))
  }
  const props = { site: "craft", design: { ...defaults.craft, sections: ["collection"] }, locale: "en", countryCode: "de" }
  const empty = render(createElement(Home, { ...props, catalog: { ...catalog, items: [] } }))
  const missing = render(createElement(Home, { ...props, catalog: { ...catalog, items: [], available: false } }))
  assert.match(empty, /No products are available/); assert.match(missing, /couldn’t load/i)
  assert.doesNotMatch(empty + missing, /Leseleuchte|href="\/de\/products\/|<img/)
})

function loadHome(themeId = "forlz-north", locale = "de", published = null, products = []) {
  const calls = []
  return { calls, Home: loadStudio("app/[countryCode]/(main)/page.tsx", { stubs: {
    ...slots, "next/navigation": { notFound: () => { throw new Error("not found") } }, "@themes": { getTheme: () => ({ id: themeId, hero: { subtitle: "Lamps" } }) },
    "@lib/data/regions": { getRegion: async () => region }, "@lib/data/products": { listProducts: async () => ({ response: { products } }) }, "@lib/market/server": { getShopLanguage: async () => locale },
    "@modules/site-studio/server": { getPublishedDesign: async site => { calls.push(site); return published }, getStudioCatalog: async (site, current, country, language) => { calls.push([site, current.id, country, language]); return catalog } },
  } }).default }
}

test("live selects only the current shop's publication; unpublished EN keeps the brands and other locales use their own fallback", async () => {
  const design = fixture(); design.copy.zh.title = "本店已发布的吊灯"
  const live = loadHome("forlz-north", "zh", design)
  assert.match(render(await live.Home(params)), /本店已发布的吊灯/); assert.deepEqual(live.calls, ["north", ["north", "reg_de", "de", "zh"]])
  assert.match(render(await loadHome("forlz-north", "en").Home(params)), /Existing North edition/)
  assert.match(render(await loadHome("forlz-craft", "en").Home(params)), /Existing brand hero/)
  assert.ok(render(await loadHome("forlz-craft", "de").Home(params)).includes(defaults.craft.copy.de.title))
  const other = loadHome("test-shop-a", "de"); await other.Home(params); assert.deepEqual(other.calls, [])
})

test("unpublished English Craft also discards non-regional quotes without changing the existing card design", async () => {
  const variant = (amount, code) => ({ calculated_price: { calculated_amount: amount, currency_code: code } })
  const output = render(await loadHome("forlz-craft", "en", null, [{ id: "lamp", title: "Craft lamp", variants: [variant(1, "usd"), variant(90, "eur")] }]).Home(params))
  assert.match(output, /Craft lamp:eur/); assert.doesNotMatch(output, /Craft lamp:usd/)
})

function loadPreview({ origin = "https://admin.example.test", referer = "https://admin.example.test/app", regionData = region, theme = "forlz-craft" } = {}) {
  const reads = []
  return { reads, page: loadStudio("app/[countryCode]/studio-preview/page.tsx", { env: { STUDIO_ADMIN_ORIGIN: origin }, stubs: {
    ...slots, "@themes": { getTheme: () => ({ id: theme }) }, "next/headers": { headers: async () => new Headers({ referer }) },
    "@lib/data/regions": { getRegion: async () => { reads.push("region"); return regionData } },
    "@modules/site-studio/server": { studioMediaBase: () => null, getStudioCatalog: async (site, current, country, language) => { reads.push([site, current.id, country, language]); return catalog } },
  } }) }
}

test("the isolated preview route is noindex, denies a foreign parent or unregistered brand before data loads, and gates product content on handshake", async () => {
  for (const context of [{ origin: "" }, { referer: "" }, { referer: "https://wrong.test" }, { theme: "preview-neutral" }]) {
    const { page, reads } = loadPreview(context)
    assert.equal(page.metadata.robots.index, false); assert.equal(page.metadata.robots.follow, false)
    const denied = render(await page.default(params)); assert.doesNotMatch(denied, /Leseleuchte|<a\s|<form\b/); assert.deepEqual(reads, [])
  }
  const noRegion = loadPreview({ regionData: null }); await noRegion.page.default(params); assert.deepEqual(noRegion.reads, ["region"])
  const allowed = loadPreview(); const waiting = render(await allowed.page.default(params))
  assert.deepEqual(allowed.reads, ["region", ["craft", "reg_de", "de", "de"]]); assert.doesNotMatch(waiting, /Leseleuchte|<a\s|<form\b/); assert.match(waiting, /lang="de"/)
})
