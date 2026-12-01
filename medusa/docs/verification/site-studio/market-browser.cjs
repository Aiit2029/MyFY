const assert = require("node:assert/strict")
const { writeFileSync } = require("node:fs")
const { createRequire } = require("node:module")
const { join } = require("node:path")
const storefront = createRequire(join(__dirname, "../../../storefront/package.json"))
const { chromium } = storefront("playwright")

const origins = { north: "http://localhost:4911", craft: "http://localhost:4912" }
const markets = { cn: { locale: "zh-CN", currency: "CNY" }, de: { locale: "de-DE", currency: "EUR" }, us: { locale: "en-US", currency: "USD" } }
const sizes = [{ width: 390, height: 844 }, { width: 1440, height: 900 }]
const report = { ranAt: new Date().toISOString(), environment: "Anonymous loopback buyer storefronts; no production or admin access", pages: [], switches: [], errors: [], scope: { blockedOffOrigin: 0, blockedOtherRoutes: 0, blockedWrites: 0, menuActionRequests: 0, allowedExternalRequests: 0, cartCookieObserved: false } }
const clean = value => value.replace(/[\s\u00a0\u202f]+/g, " ").trim()
const quote = (amount, country, locale) => clean(new Intl.NumberFormat(locale, { style: "currency", currency: markets[country].currency }).format(amount))
const out = () => writeFileSync(join(__dirname, "market-results.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8")
const publicPath = /^\/(us|cn|de)(?:\/(?:store|products\/[a-z0-9][a-z0-9_-]*))?\/?$/

async function scopedContext(browser, viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: "reduce", serviceWorkers: "block", acceptDownloads: false })
  context.setDefaultTimeout(7000)
  const gate = { menuOrigin: null }
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url())
    if (!Object.values(origins).includes(url.origin)) { report.scope.blockedOffOrigin++; return route.abort() }
    if (request.method() === "POST" && gate.menuOrigin === url.origin && /^\/(cn|us|de)\/store$/.test(url.pathname) && !!request.headers()["next-action"]) {
      report.scope.menuActionRequests++; return route.continue()
    }
    if (!["GET", "HEAD"].includes(request.method())) { report.scope.blockedWrites++; return route.abort() }
    if (publicPath.test(url.pathname) || url.pathname.startsWith("/_next/static/") || /^\/(?:themes|static|images)\/[\w./-]+$/.test(url.pathname) || url.pathname === "/favicon.ico") return route.continue()
    report.scope.blockedOtherRoutes++; return route.abort()
  })
  await context.routeWebSocket("**/*", socket => socket.close())
  return { context, gate }
}

async function ensureNoCart(context) {
  if ((await context.cookies()).some(cookie => /^_medusa_(?:cart|jwt)/.test(cookie.name))) {
    report.scope.cartCookieObserved = true
    throw new Error("Unexpected cart or authenticated browser state; stopping before menu action")
  }
}

async function visit(page, url) {
  const target = new URL(url)
  assert.ok(Object.values(origins).includes(target.origin) && publicPath.test(target.pathname))
  const response = await page.goto(url, { waitUntil: "load", timeout: 20000 })
  assert.equal(response?.status(), 200, `${target.pathname} HTTP`)
  await page.waitForLoadState("networkidle")
}

async function snapshot(page, name) {
  const file = `market-${name}.png`
  await page.screenshot({ path: join(__dirname, file), animations: "disabled" })
  return file
}

async function layout(page) {
  return page.evaluate(() => ({ width: innerWidth, documentWidth: document.documentElement.scrollWidth, lang: document.documentElement.lang,
    brand: document.documentElement.dataset.shopTheme, heading: document.querySelector("h1")?.innerText?.trim() }))
}

async function firstCard(page) {
  const card = page.getByTestId("products-list").locator("li a").first()
  await card.waitFor()
  return { href: await card.getAttribute("href"), name: clean(await card.getByTestId("product-title").innerText()), price: clean(await card.getByTestId("price").innerText()) }
}

async function inspect(browser, site, country, viewport) {
  const { context } = await scopedContext(browser, viewport)
  const id = `${site}-${country}-${viewport.width}`
  const row = { site, country, currency: markets[country].currency, viewport: viewport.width, passed: false }
  report.pages.push(row)
  try {
    const page = await context.newPage()
    await visit(page, `${origins[site]}/${country}`)
    row.home = { ...await layout(page), screenshot: await snapshot(page, `${id}-home`) }
    row.home.products = await page.evaluate(country => [...document.querySelectorAll(`main a[href^="/${country}/products/"]`)]
      .filter(anchor => anchor.querySelector("h3")).slice(0, 8).map(anchor => ({ name: anchor.querySelector("h3").textContent.trim(), caption: anchor.innerText.replace(/\s+/g, " ").trim().slice(0, 250) })), country)
    await visit(page, `${origins[site]}/${country}/store`)
    row.store = { ...await layout(page), ...await firstCard(page), screenshot: await snapshot(page, `${id}-store`) }
    assert.ok(row.store.href.startsWith(`/${country}/products/`))
    await visit(page, `${origins[site]}${row.store.href}`)
    const price = page.getByTestId("product-price").first()
    row.product = { ...await layout(page), price: clean(await price.innerText()), amount: Number(await price.getAttribute("data-value")), screenshot: await snapshot(page, `${id}-product`) }
    assert.equal(row.home.lang, markets[country].locale); assert.equal(row.home.brand, `forlz-${site}`); assert.ok(row.home.heading)
    assert.equal(row.store.lang, markets[country].locale); assert.equal(row.product.lang, row.store.lang)
    assert.equal(row.store.brand, `forlz-${site}`); assert.equal(row.product.brand, row.store.brand)
    assert.equal(row.store.name, row.product.heading); assert.ok(row.product.amount >= 0 && Number.isFinite(row.product.amount))
    assert.equal(row.store.price, quote(row.product.amount, country, row.store.lang)); assert.equal(row.product.price, row.store.price)
    row.regionalCatalogPassed = true
    await ensureNoCart(context)
    assert.equal(row.home.width, row.home.documentWidth); assert.equal(row.store.width, row.store.documentWidth); assert.equal(row.product.width, row.product.documentWidth)
    row.passed = true
  } catch (error) { report.errors.push({ check: id, message: error.message.split("\n").slice(0, 4).join(" ") }) }
  finally { await context.close(); out() }
}

async function chooser(page, context, gate, site, locale, country, saveMenu) {
  await ensureNoCart(context)
  await page.getByTestId("nav-menu-button").click()
  const languages = page.getByTestId("shop-language"), countries = page.getByTestId("shop-market")
  const opts = await countries.locator("option").evaluateAll(nodes => nodes.map(option => ({ code: option.value, label: option.textContent.trim(), enabled: !option.disabled })))
  for (const [code, market] of Object.entries(markets)) assert.ok(opts.some(option => option.code === code && option.enabled && option.label.includes(market.currency)), `Missing active ${market.currency}`)
  await languages.selectOption(locale); await countries.selectOption(country)
  const screenshot = saveMenu ? await snapshot(page, saveMenu) : null
  gate.menuOrigin = origins[site]
  try {
    await page.getByTestId("apply-shop-market").click()
    await page.waitForFunction(([code, language]) => location.pathname === `/${code}/store` && document.documentElement.lang.startsWith(language) && !document.querySelector('[data-testid="shop-language"]'), [country, locale], { timeout: 15000 })
    await page.waitForLoadState("networkidle")
  } finally { gate.menuOrigin = null }
  const url = new URL(page.url())
  assert.equal(url.origin, origins[site]); assert.equal(url.pathname, `/${country}/store`)
  return { site, path: url.pathname + url.search, ...await layout(page), card: await firstCard(page), ...(screenshot ? { menu: { options: opts, screenshot } } : {}) }
}

async function switches(browser, viewport) {
  const { context, gate } = await scopedContext(browser, viewport)
  const observations = { viewport: viewport.width, passed: false }
  report.switches.push(observations)
  try {
    const page = await context.newPage()
    const initialPath = "/us/store?sortBy=title&campaign=checkpoint"
    await visit(page, origins.north + initialPath)
    const amounts = (site, country) => report.pages.find(row => row.site === site && row.country === country && row.passed).product.amount
    observations.sameMarketLanguageChange = await chooser(page, context, gate, "north", "zh", "us", `north-menu-${viewport.width}`)
    const same = observations.sameMarketLanguageChange
    assert.equal(same.path, initialPath); assert.equal(same.card.price, quote(amounts("north", "us"), "us", "zh-CN"))
    observations.sameLanguageMarketChange = await chooser(page, context, gate, "north", "zh", "de")
    const changed = observations.sameLanguageMarketChange
    assert.equal(changed.path, "/de/store?sortBy=title"); assert.equal(changed.card.price, quote(amounts("north", "de"), "de", "zh-CN"))
    assert.equal(changed.card.name, same.card.name)
    await visit(page, origins.craft + "/us/store")
    observations.craftBeforePreference = await layout(page); assert.equal(observations.craftBeforePreference.lang, "en-US")
    observations.craftAfterPreference = await chooser(page, context, gate, "craft", "de", "us", `craft-menu-${viewport.width}`)
    assert.equal(observations.craftAfterPreference.card.price, quote(amounts("craft", "us"), "us", "de-DE"))
    await visit(page, origins.north + "/us/store"); observations.northAfterCraft = await layout(page); assert.equal(observations.northAfterCraft.lang, "zh-CN")
    await visit(page, origins.craft + "/cn/store"); observations.craftInChina = { ...await layout(page), card: await firstCard(page) }; assert.equal(observations.craftInChina.lang, "de-DE"); assert.equal(observations.craftInChina.card.price, quote(amounts("craft", "cn"), "cn", "de-DE"))
    await ensureNoCart(context)
    observations.passed = true
  } catch (error) { report.errors.push({ check: `menu-${viewport.width}`, message: error.message.split("\n").slice(0, 4).join(" ") }) }
  finally { await context.close(); out() }
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-background-networking", "--disable-sync", "--disable-component-update", "--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND"] })
  try {
    for (const viewport of sizes) for (const country of Object.keys(markets)) await Promise.all(Object.keys(origins).map(site => inspect(browser, site, country, viewport)))
    await Promise.all(sizes.map(viewport => switches(browser, viewport)))
    report.passed = report.pages.every(row => row.passed) && report.switches.every(row => row.passed) && !report.errors.length
    out(); console.log(JSON.stringify({ passed: report.passed, pages: report.pages.length, switches: report.switches.length, errors: report.errors, scope: report.scope }))
    if (!report.passed) process.exitCode = 1
  } finally { await browser.close() }
}
main().catch(error => { console.error(error.message.split("\n")[0]); process.exitCode = 1 })
