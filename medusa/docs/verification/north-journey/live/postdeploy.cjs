const fs = require("node:fs")
const path = require("node:path")
const { createRequire } = require("node:module")
const localRequire = createRequire(path.resolve(__dirname, "../../../../storefront/package.json"))
const { chromium } = localRequire("@playwright/test")
async function run() {
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  const report = { recordedAt: new Date().toISOString(), results: [] }
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } })
      await context.route("**/*", route => ["GET", "HEAD"].includes(route.request().method()) ? route.continue() : route.abort())
      const page = await context.newPage()
      const errors = []
      page.on("pageerror", error => errors.push(error.message))
      const flagship = "https://north.forlz.com/us/products/danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room"
      const response = await page.goto(flagship, { waitUntil: "domcontentloaded", timeout: 45000 })
      await page.getByTestId("gallery-main").waitFor()
      await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {})
      await page.waitForTimeout(2000)
      const thumbnails = page.locator('[aria-label="Image thumbnails"] button[aria-label]')
      const initialCount = await thumbnails.count()
      const expand = page.getByRole("button", { name: "View all 68 images", exact: true })
      const result = { width, flagshipStatus: response.status(), initialCount, initialDocumentWidth: await page.evaluate(() => document.documentElement.scrollWidth), errors }
      report.results.push(result)
      if (await expand.count()) {
        await expand.click()
        await page.waitForTimeout(500)
        result.expandedCount = await thumbnails.count()
        result.galleryAfterExpand = await page.locator('[aria-label="Product images"]').innerText()
        result.lastThumbnailLabel = await thumbnails.last().getAttribute("aria-label")
        await thumbnails.last().click()
        result.selectedBefore = await page.locator('[data-testid="gallery-main"] img').getAttribute("src")
        if (await page.getByRole("button", { name: "Show fewer", exact: true }).count()) await page.getByRole("button", { name: "Show fewer", exact: true }).click()
        else result.galleryFailure = "Clicking View all did not expose Show fewer"
        result.collapsedCount = await thumbnails.count()
        result.selectedAfter = await page.locator('[data-testid="gallery-main"] img').getAttribute("src")
        result.selectionPreserved = result.selectedBefore === result.selectedAfter
        result.ariaExpanded = await expand.getAttribute("aria-expanded")
      } else result.galleryFailure = "View all 68 images button not found"
      await page.screenshot({ path: path.join(__dirname, `after-gallery-${width}.png`) })
      await page.evaluate(() => window.scrollTo(0, 1700))
      await page.waitForTimeout(500)
      const buyButtons = page.getByRole("button", { name: /^Add to cart$/i })
      result.buyButtonBounds = []
      for (let index = 0; index < await buyButtons.count(); index++) result.buyButtonBounds.push(await buyButtons.nth(index).boundingBox())
      result.aiButtonBounds = await page.getByTestId("ai-assistant-toggle").boundingBox()
      result.aiToggle = await page.getByTestId("ai-assistant-toggle").innerText()
      result.scrolledWidth = await page.evaluate(() => document.documentElement.scrollWidth)
      await page.screenshot({ path: path.join(__dirname, `after-mobile-controls-${width}.png`) })
      await page.getByTestId("ai-assistant-toggle").click()
      await page.waitForTimeout(500)
      if (!await page.getByTestId("ai-assistant-panel").count()) {
        result.assistantFirstClickUnresponsive = true
        await page.getByTestId("ai-assistant-toggle").click()
      }
      result.assistantPanel = await page.getByTestId("ai-assistant-panel").innerText()
      result.assistantPlaceholder = await page.getByTestId("ai-assistant-panel").locator("input").getAttribute("placeholder")
      await page.screenshot({ path: path.join(__dirname, `after-assistant-${width}.png`) })
      await page.goto("https://north.forlz.com/us/products/torvella-round-ceiling-light-sculptural-disc-flush-mount-modern-natural-bedroom-lighting", { waitUntil: "domcontentloaded", timeout: 45000 })
      await page.locator("h1").first().waitFor()
      const body = await page.locator("body").innerText()
      const companion = body.indexOf("Your Buying Companion")
      result.torvellaBulbLines = body.split("\n").filter(line => /bulb|integrated led|light source/i.test(line))
      result.torvellaCompanion = companion >= 0 ? body.slice(companion, companion + 700) : "Heading not found"
      const heading = page.getByText("Your Buying Companion", { exact: true })
      if (await heading.count()) await heading.scrollIntoViewIfNeeded()
      await page.screenshot({ path: path.join(__dirname, `after-torvella-${width}.png`) })
      await context.close()
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(__dirname, "postdeploy.json"), JSON.stringify(report, null, 2)) }
  console.log(JSON.stringify(report, null, 2))
}
run().catch(error => { console.error(error.message); process.exit(1) })
