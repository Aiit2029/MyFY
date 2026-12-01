const { test } = require("node:test")
const assert = require("node:assert/strict")
const path = require("node:path")
const fs = require("node:fs")
const vm = require("node:vm")
const { createRequire } = require("node:module")
const localRequire = createRequire(path.resolve(__dirname, "../../../../storefront/package.json"))
const { chromium, expect } = localRequire("@playwright/test")
const React = localRequire("react")
const { renderToString } = localRequire("react-dom/server")
const { verifyAssistantInteraction } = require("./checkout-hydration.cjs")

async function bundleFixture() {
  const webpack = localRequire("webpack")
  let bundle
  const compiler = webpack({
    mode: "development", devtool: false, context: __dirname,
    experiments: { typescript: false },
    module: { rules: [{ test: /\.tsx$/, type: "javascript/auto" }] },
    entry: "./checkout-fixture-entry.cjs",
    output: { path: __dirname, filename: "checkout-offline-memory.js" },
    resolve: { modules: [path.resolve(__dirname, "../../../../storefront/node_modules")], alias: {
      "next/link$": path.join(__dirname, "checkout-fixture-next.cjs"),
      "next/navigation$": path.join(__dirname, "checkout-fixture-next.cjs"),
    } },
  })
  compiler.outputFileSystem = { mkdir(_path, callback) { callback() }, writeFile(_path, data, callback) { bundle = data.toString(); callback() }, stat(_path, callback) { callback(Object.assign(new Error("Absent"), { code: "ENOENT" })) } }
  await new Promise((resolve, reject) => compiler.run((error, stats) => error || stats.hasErrors() ? reject(error || new Error(stats.toString({ all: false, errors: true }))) : resolve()))
  await new Promise(resolve => compiler.close(resolve))
  return bundle
}

test("real assistant recovers from an early click while a read-only cart action is blocked offline", async () => {
  const bundle = await bundleFixture()
  const source = fs.readFileSync(path.resolve(__dirname, "../../../../storefront/src/modules/layout/components/ai-shopping-assistant/index.tsx"), "utf8")
  const compiled = require("./checkout-fixture-loader.cjs")(source)
  const exports = {}
  vm.runInNewContext(compiled, { exports, require(name) {
    if (name === "next/navigation") return { useParams: () => ({ countryCode: "us" }), usePathname: () => "/us/products/offline-fixture" }
    if (name === "next/link") return props => React.createElement("a", props)
    return localRequire(name)
  } })
  const html = renderToString(React.createElement(exports.default))
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  let blockedReadAction = 0
  let otherPosts = 0
  try {
    const context = await browser.newContext({ serviceWorkers: "block" })
    await context.route("**/*", route => {
      const request = route.request()
      if (request.method() === "POST") {
        if (request.headers()["next-action"] === "offline-retrieve-cart") blockedReadAction++
        else otherPosts++
        return route.abort()
      }
      if (request.url() === "https://offline.invalid/") return route.fulfill({ contentType: "text/html", body: `<div id="root">${html}</div>` })
      return route.abort()
    })
    const page = await context.newPage()
    await page.goto("https://offline.invalid/")
    await page.addScriptTag({ content: bundle })
    await page.getByTestId("ai-assistant-toggle").click()
    await expect(page.getByTestId("ai-assistant-panel")).toHaveCount(0)
    await assert.rejects(expect(page.getByTestId("ai-assistant-panel")).toBeVisible({ timeout: 200 }))
    await page.evaluate(() => setTimeout(() => window.startOfflineHydration(), 700))
    await verifyAssistantInteraction(page, expect)
    await expect.poll(() => blockedReadAction).toBe(1)
    assert.equal(otherPosts, 0)
  } finally {
    await browser.close()
  }
})
