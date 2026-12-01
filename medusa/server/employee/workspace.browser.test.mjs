import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { after, before, test } from "node:test"
import { build } from "vite"

const { chromium } = createRequire(resolve(import.meta.dirname, "../../storefront/package.json"))("playwright")
const origin = "https://employee-workspace.test", assetBase = "/static/team/"
const site = { id: "north", name: "Forlz North", role: "viewer" }
const itemDate = "2024-08-12T12:00:00Z"
const product = index => ({ id: `prod_${index}`, title: `Lamp ${index}`, status: "draft" })
let assets, browser

before(async () => {
  const bundle = await build({ root: import.meta.dirname, configFile: false, publicDir: false, logLevel: "error", base: assetBase, build: { write: false, target: "esnext" } })
  assets = new Map(bundle.output.map(file => [file.fileName, file.type === "chunk" ? file.code : file.source]))
  const edge = process.platform === "win32" && resolve(process.env["ProgramFiles(x86)"] || "C:/Program Files (x86)", "Microsoft/Edge/Application/msedge.exe")
  browser = await chromium.launch({ headless: true, executablePath: process.env.STUDIO_BROWSER_EXECUTABLE || (edge && existsSync(edge) ? edge : undefined) })
})
after(async () => { await browser?.close() })

async function workspace(task) {
  const context = await browser.newContext({ serviceWorkers: "block", locale: "en-US", timezoneId: "UTC" })
  task.after(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const state = { products: Array.from({ length: 21 }, (_, index) => product(index + 1)), siteReads: 0, signOuts: 0, signedIn: true }
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  task.after(() => assert.deepEqual(errors, []))
  await context.route("**/*", async intercepted => {
    const request = intercepted.request(), url = new URL(request.url())
    const json = (body, status = 200) => intercepted.fulfill({ status, json: body })
    if (url.origin !== origin) return intercepted.abort()
    if (url.pathname === "/team") return intercepted.fulfill({ contentType: "text/html", body: assets.get("index.html") })
    if (url.pathname.startsWith(assetBase) && assets.has(url.pathname.slice(assetBase.length))) {
      return intercepted.fulfill({ contentType: url.pathname.endsWith(".css") ? "text/css" : "text/javascript", body: assets.get(url.pathname.slice(assetBase.length)) })
    }
    if (url.pathname === "/team-api/session" && request.method() === "DELETE") {
      if (++state.signOuts === 1) return json({}, 503)
      state.signedIn = false; return json({ ok: true })
    }
    if (url.pathname === "/team-api/sites" && request.method() === "GET") {
      state.siteReads++; return state.signedIn ? json({ sites: [site] }) : json({}, 401)
    }
    if (url.pathname === "/team-api/sites/north/products") {
      const offset = Number(url.searchParams.get("offset"))
      return json({ offset, count: state.products.length, limit: 20, rows: state.products.slice(offset, offset + 20) })
    }
    const row = state.products.find(item => url.pathname === `/team-api/sites/north/products/${item.id}`)
    if (row) return json({ item: { ...row, created_at: itemDate } })
    return intercepted.abort()
  })
  return { page, state, button: name => page.getByRole("button", { name, exact: true }) }
}

test("an unconfirmed sign-out stays locked across periodic and focus refreshes; retry sends another sign-out", async task => {
  const { page, state, button } = await workspace(task)
  await page.clock.install()
  await page.goto(`${origin}/team`)
  await page.getByRole("heading", { name: "My sites" }).waitFor()
  await button("Sign out").click()
  const retry = page.getByRole("button", { name: /try again|retry|sign out/i })
  await retry.waitFor()
  const readsAfterFailure = state.siteReads
  await page.clock.fastForward(31000)
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
  await page.waitForLoadState("networkidle")
  assert.equal(state.siteReads, readsAfterFailure)
  assert.equal(await page.getByRole("link", { name: /Forlz North/ }).count(), 0)
  await retry.click()
  await page.getByRole("heading", { name: "Employee sign-in" }).waitFor()
  assert.equal(state.signOuts, 2)
})

test("old record details disappear when paging and when refresh removes the selected record", async task => {
  const { page, state, button } = await workspace(task)
  await page.goto(`${origin}/team#north/products`)
  await button("Lamp 1").click(); await page.getByRole("heading", { name: "Lamp 1", exact: true }).waitFor()
  await button("Next").click(); await button("Lamp 21").waitFor()
  assert.equal(await page.getByRole("heading", { name: "Lamp 1", exact: true }).count(), 0)
  await button("Lamp 21").click(); await page.getByRole("heading", { name: "Lamp 21", exact: true }).waitFor()
  state.products[20] = product(22)
  await button("Refresh").click(); await button("Lamp 22").waitFor()
  assert.equal(await page.getByRole("heading", { name: "Lamp 21", exact: true }).count(), 0)
})

test("an already open date follows a language change without reopening the record", async task => {
  const { page, button } = await workspace(task)
  await page.goto(`${origin}/team#north/products`); await button("Lamp 1").click(); await page.locator("time").waitFor()
  const language = page.getByRole("combobox"), date = page.locator("time")
  await language.selectOption("de"); await button("Details schließen").waitFor()
  assert.equal(await date.innerText(), "12.08.2024")
  await language.selectOption("zh"); await button("关闭详情").waitFor()
  assert.equal(await date.innerText(), "2024年8月12日")
})
