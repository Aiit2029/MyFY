const fs = require("node:fs")
const path = require("node:path")
const http = require("node:http")
const { spawn } = require("node:child_process")
const { createRequire } = require("node:module")
const root = path.resolve(__dirname, "../../../../storefront")
const localRequire = createRequire(path.join(root, "package.json"))
const { chromium } = localRequire("@playwright/test")
const region = { id: "reg_fixture", name: "Synthetic US", currency_code: "usd", countries: [{ iso_2: "us", iso_3: "usa", display_name: "United States", name: "UNITED STATES" }] }
const calls = []
let base
const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://localhost")
  calls.push({ method: request.method, path: url.pathname })
  response.setHeader("Content-Type", "application/json")
  const price = { calculated_amount: 120, original_amount: 120, currency_code: "usd", calculated_price: { price_list_type: "sale" } }
  const product = { id: "prod_fixture", title: "Synthetic North Pendant", handle: "synthetic-north-pendant", status: "published", description: "Synthetic fixture for local page verification only.", thumbnail: `${base}/image.svg`, images: [{ id: "img_fixture", url: `${base}/image.svg` }], options: [{ id: "opt_color", title: "Color", values: [{ id: "val_white", value: "White", option_id: "opt_color" }] }], variants: [{ id: "variant_fixture", title: "White", manage_inventory: false, allow_backorder: false, calculated_price: price, options: [{ id: "val_white", value: "White", option_id: "opt_color" }] }], categories: [], tags: [], metadata: {}, created_at: "2026-01-01T00:00:00Z" }
  if (url.pathname === "/image.svg") { response.setHeader("Content-Type", "image/svg+xml"); return response.end('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#ded7c9"/><text x="50" y="300" font-size="30">Synthetic pendant</text></svg>') }
  if (request.method !== "GET") { response.statusCode = 405; return response.end(JSON.stringify({ message: "Read-only synthetic backend; writes disabled" })) }
  const data = url.pathname === "/store/regions" ? { regions: [region] } : url.pathname.startsWith("/store/regions/") ? { region } : url.pathname === "/store/products" ? { products: [product], count: 1, offset: 0, limit: 12 } : url.pathname === "/store/product-categories" ? { product_categories: [], count: 0 } : url.pathname === "/store/collections" ? { collections: [], count: 0 } : null
  if (!data) response.statusCode = 404
  response.end(JSON.stringify(data || { message: "Synthetic endpoint not implemented" }))
})
async function run() {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))
  base = `http://127.0.0.1:${server.address().port}`
  const portServer = http.createServer()
  await new Promise(resolve => portServer.listen(0, "127.0.0.1", resolve))
  const port = portServer.address().port
  await new Promise(resolve => portServer.close(resolve))
  process.env.NEXT_PUBLIC_SHOP_THEME = "forlz-north"
  const next = spawn(process.execPath, ["--require", path.join(__dirname, "isolate.cjs"), localRequire.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], { cwd: root, env: { ...process.env, PORT: String(port), NEXT_DIST_DIR: ".next/shop-a", MEDUSA_BACKEND_URL: base, NEXT_PUBLIC_MEDUSA_BACKEND_URL: base, NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: "pk_synthetic", SYNTHETIC_BACKEND: base, NEXT_TELEMETRY_DISABLED: "1" }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
  let logs = ""
  next.stdout.on("data", chunk => { logs += chunk })
  next.stderr.on("data", chunk => { logs += chunk })
  let browser
  const reports = []
  try {
    for (let attempt = 0; attempt < 60 && !logs.includes("Ready"); attempt++) await new Promise(resolve => setTimeout(resolve, 500))
    browser = await chromium.launch({ channel: "chrome", headless: true })
    for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } })
      const errors = []
      page.on("pageerror", error => errors.push(error.message))
      await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort())
      for (const pagePath of ["/us", "/us/products/synthetic-north-pendant", "/us/cart", "/us/checkout"]) {
        let response
        let entry = "direct navigation"
        if (pagePath.includes("/products/")) {
          const productLink = page.locator('a[href="/us/products/synthetic-north-pendant"]').first()
          await productLink.click()
          await page.waitForURL(`**${pagePath}`)
          await page.waitForLoadState("networkidle")
          entry = "clicked rendered homepage product link"
        } else response = await page.goto(`http://127.0.0.1:${port}${pagePath}`, { waitUntil: "networkidle", timeout: 30000 })
        const name = pagePath.includes("products") ? "product" : pagePath.split("/").at(-1)
        const body = await page.locator("body").innerText()
        reports.push({ width, pagePath, entry, reached: new URL(page.url()).pathname, status: response?.status() ?? null, title: await page.title(), text: body.slice(0, 2600), errors: [...errors], documentWidth: await page.evaluate(() => document.documentElement.scrollWidth) })
        await page.screenshot({ path: path.join(__dirname, `${name}-${width}.png`) })
      }
      await page.close()
    }
  } finally {
    if (browser) await browser.close()
    next.kill()
    await new Promise(resolve => server.close(resolve))
    fs.writeFileSync(path.join(__dirname, "results.json"), JSON.stringify({ reports, calls }, null, 2))
    fs.writeFileSync(path.join(__dirname, "server.log"), logs.replace(/https?:\/\/[^\s)]+/g, "[URL omitted]"))
  }
  console.log(JSON.stringify(reports.map(({ text, ...report }) => report), null, 2))
}
run().catch(error => { console.error(error.message); process.exit(1) })
