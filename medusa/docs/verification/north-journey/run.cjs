const fs = require("node:fs")
const path = require("node:path")
const http = require("node:http")
const { createRequire } = require("node:module")
const localRequire = createRequire(path.resolve(__dirname, "../../../storefront/package.json"))
const webpack = localRequire("webpack")
const postcss = localRequire("postcss")
const tailwind = localRequire("tailwindcss")
const { chromium } = localRequire("@playwright/test")
const root = path.resolve(__dirname, "../../../storefront")
const output = path.join(__dirname, "generated")
fs.mkdirSync(output, { recursive: true })
async function run() {
  const config = require(path.join(root, "tailwind.config.js"))
  config.content = [path.join(root, "src/modules/products/components/image-gallery/**/*.{tsx,mjs}"), path.join(root, "src/modules/layout/components/ai-shopping-assistant/index.tsx")]
  const css = await postcss([tailwind(config)]).process("@tailwind base;@tailwind components;@tailwind utilities; :root{--myfy-primary:#243a37;--myfy-border:#ddd;--myfy-bg:#fff;--myfy-muted:#eee}", { from: undefined })
  fs.writeFileSync(path.join(output, "style.css"), css.css)
  await new Promise((resolve, reject) => webpack({ mode: "development", devtool: false, entry: path.join(__dirname, "fixture.tsx"), output: { path: output, filename: "bundle.js" }, module: { rules: [{ test: /\.tsx?$/, use: path.join(__dirname, "typescript-loader.cjs") }] }, resolve: { extensions: [".tsx", ".ts", ".js", ".mjs"], modules: [path.join(root, "node_modules"), "node_modules"], alias: { "next/image": path.join(__dirname, "next-adapter.tsx"), "next/link": path.join(__dirname, "next-adapter.tsx"), "next/navigation": path.join(__dirname, "next-adapter.tsx"), "@lib": path.join(root, "src/lib") } } }, (error, stats) => error || stats.hasErrors() ? reject(error || new Error(stats.toString({ all: false, errors: true }))) : resolve()))
  const server = http.createServer((request, response) => {
    if (request.url.startsWith("/image/")) {
      const label = request.url.match(/\d+/)[0]
      response.setHeader("Content-Type", "image/svg+xml")
      response.end(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#e6ded0"/><text x="100" y="300" font-size="40">Synthetic image ${label}</text></svg>`)
    } else if (request.url === "/api/ai-chat") {
      response.setHeader("Content-Type", "application/json")
      response.end(JSON.stringify({ reply: "| Product | Price | Checkout |\n| --- | --- | --- |\n| **Synthetic pendant** | $120 | /buy/variant_fixture:1 |\n\nTry /buy/variant_second:1. Synthetic policy: 30-day returns.", citations: [], product_cards: [] }))
    } else if (["/bundle.js", "/style.css"].includes(request.url)) {
      response.setHeader("Content-Type", request.url.endsWith(".js") ? "text/javascript" : "text/css")
      response.end(fs.readFileSync(path.join(output, request.url.slice(1))))
    } else response.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="root"></div><script src="/bundle.js"></script>')
  })
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  const evidence = []
  try {
    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const page = await browser.newPage({ viewport })
      const errors = []
      page.on("pageerror", error => errors.push(error.message))
      await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort())
      const url = `http://127.0.0.1:${server.address().port}`
      await page.goto(url)
      await page.getByTestId("gallery-main").waitFor()
      const initialCount = await page.locator('[aria-label="Image thumbnails"] button[aria-label]').count()
      const initialWidth = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }))
      await page.screenshot({ path: path.join(__dirname, `gallery-${viewport.width}.png`) })
      await page.getByRole("button", { name: "View all 68 images" }).click()
      const expandedCount = await page.locator('[aria-label="Image thumbnails"] button[aria-label]').count()
      const collapseButtons = await page.getByRole("button", { name: /show fewer|show less|collapse/i }).count()
      await page.getByRole("button", { name: "Show image 68 of 68", exact: true }).click()
      const expandedState = await page.getByRole("button", { name: "Show fewer" }).getAttribute("aria-expanded")
      await page.getByRole("button", { name: "Show fewer" }).click()
      const collapsedCount = await page.locator('[aria-label="Image thumbnails"] button[aria-label]').count()
      const collapsedImage = await page.locator('[data-testid="gallery-main"] img').getAttribute("src")
      const collapsedState = await page.getByRole("button", { name: "View all 68 images" }).getAttribute("aria-expanded")
      await page.getByRole("button", { name: "View all 68 images" }).focus()
      await page.keyboard.press("Enter")
      await page.getByRole("button", { name: "Show fewer" }).press("Space")
      const keyboardCollapsedCount = await page.locator('[aria-label="Image thumbnails"] button[aria-label]').count()
      await page.screenshot({ path: path.join(__dirname, `gallery-collapsed-${viewport.width}.png`) })
      await page.goto(`${url}/?v_id=last`)
      await page.waitForFunction(() => document.querySelector('[data-testid="gallery-main"] img')?.getAttribute("src") === "/image/67.svg")
      const variantImage = await page.locator('[data-testid="gallery-main"] img').getAttribute("src")
      await page.getByTestId("ai-assistant-toggle").click()
      await page.getByRole("button", { name: "Pendant lights under $150?", exact: true }).click()
      await page.locator("table").waitFor()
      const panel = page.getByTestId("ai-assistant-panel")
      const text = await panel.innerText()
      const report = { viewport, initialCount, initialWidth, expandedCount, collapseButtons, variantImage, tableCount: await panel.locator("table").count(), checkoutLinks: await panel.locator('a[href^="/buy/"]').count(), rawTableVisible: text.includes("| ---"), rawBuyVisible: text.includes("/buy/"), englishTitle: text.includes("Forlz North Lighting Concierge"), englishPlaceholder: await panel.locator("input").getAttribute("placeholder"), panelBounds: await panel.boundingBox(), finalWidth: await page.evaluate(() => document.documentElement.scrollWidth), errors }
      await page.screenshot({ path: path.join(__dirname, `assistant-${viewport.width}.png`) })
      Object.assign(report, { expandedState, collapsedState, collapsedCount, collapsedImage, keyboardCollapsedCount })
      if (collapsedCount !== 8 || collapsedImage !== "/image/67.svg" || keyboardCollapsedCount !== 8 || expandedState !== "true" || collapsedState !== "false") throw new Error("Gallery collapse regression")
      evidence.push(report)
      await page.close()
    }
  } finally {
    await browser.close()
    await new Promise(resolve => server.close(resolve))
    for (const name of ["bundle.js", "style.css"]) fs.unlinkSync(path.join(output, name))
    fs.rmdirSync(output)
  }
  fs.writeFileSync(path.join(__dirname, "results.json"), JSON.stringify(evidence, null, 2))
  console.log(JSON.stringify(evidence, null, 2))
}
run().catch(error => { console.error(error); process.exit(1) })
