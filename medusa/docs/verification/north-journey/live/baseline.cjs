const fs = require("node:fs")
const path = require("node:path")
const { createRequire } = require("node:module")
const localRequire = createRequire(path.resolve(__dirname, "../../../../storefront/package.json"))
const { chromium } = localRequire("@playwright/test")
async function run() {
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const results = { recordedAt: new Date().toISOString(), cookieState: "fresh isolated context; no imported cookies", pages: [] }
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  await context.route("**/*", route => {
    const request = route.request()
    if (!["GET", "HEAD"].includes(request.method())) return route.abort()
    return route.continue()
  })
  try {
    const home = await page.goto("https://north.forlz.com/us", { waitUntil: "domcontentloaded", timeout: 45000 })
    await page.locator("h1").first().waitFor()
    const links = await page.locator('a[href*="/products/"]').evaluateAll(elements => elements.map(element => ({ text: element.textContent.trim(), href: element.getAttribute("href") })))
    results.pages.push({ kind: "home", status: home.status(), title: await page.title(), links })
    const flagship = links.find(link => /signature|details.*finishes/i.test(link.text)) || links[0]
    const targets = [ { kind: "flagship", href: flagship.href }, { kind: "torvella", href: "/us/products/torvella-round-ceiling-light-sculptural-disc-flush-mount-modern-natural-bedroom-lighting" } ]
    for (const target of targets) {
      const response = await page.goto(new URL(target.href, "https://north.forlz.com").href, { waitUntil: "domcontentloaded", timeout: 45000 })
      await page.locator("h1").first().waitFor()
      await page.waitForTimeout(800)
      const body = await page.locator("body").innerText()
      const companionIndex = body.indexOf("Your Buying Companion")
      const gallery = await page.locator('[aria-label="Product images"]').innerText().catch(() => "not found")
      results.pages.push({ kind: target.kind, url: page.url(), status: response.status(), title: await page.title(), gallery, thumbnailCount: await page.locator('[aria-label="Image thumbnails"] button[aria-label]').count(), companion: companionIndex >= 0 ? body.slice(companionIndex, companionIndex + 1800) : "Heading not found", bulbLines: body.split("\n").filter(line => /bulb|integrated led/i.test(line)), assistantToggle: await page.getByTestId("ai-assistant-toggle").innerText().catch(() => "not found"), errors: [...errors] })
      await page.screenshot({ path: path.join(__dirname, `baseline-${target.kind}.png`) })
    }
    const toggle = page.getByTestId("ai-assistant-toggle")
    if (await toggle.count()) {
      await toggle.click()
      results.assistantPanel = await page.getByTestId("ai-assistant-panel").innerText()
      await page.screenshot({ path: path.join(__dirname, "baseline-assistant.png") })
    }
  } finally {
    fs.writeFileSync(path.join(__dirname, "baseline.json"), JSON.stringify(results, null, 2))
    await browser.close()
  }
  console.log(JSON.stringify(results, null, 2))
}
run().catch(error => { console.error(error.message); process.exit(1) })
