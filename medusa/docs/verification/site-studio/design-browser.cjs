const { readFileSync, writeFileSync } = require("node:fs")
const { createRequire } = require("node:module")
const { join } = require("node:path")
const { isDeepStrictEqual: same } = require("node:util")
const { chromium } = createRequire(join(__dirname, "../../../storefront/package.json"))("playwright")
const origin = { admin: "http://127.0.0.1:4910", north: "http://localhost:4911", craft: "http://localhost:4912" }
const base = "/admin/myfy/site-studio"
const defaults = require("../../../storefront/src/modules/site-studio/defaults.json").north
const title = { zh: "把暮色留在餐桌上。", de: "Wenn das Licht am Tisch bleibt.", en: "When the light lingers at the table." }
const description = { zh: "山窗渐暗，层叠的灯罩把光收在餐桌中央。从第一道菜到最后一杯茶，让灯光陪这一桌人慢慢坐。", de: "Draußen wird es dunkel. Die gestaffelten Schirme lenken das Licht auf den Tisch – vom ersten Teller bis zur letzten Tasse Tee.", en: "As the window darkens, layered shades draw light to the table, from the first plate to the last cup of tea." }
const labels = { title: "Hero title", description: "Description", cta: "Button label", collectionTitle: "Collection heading" }
const buttons = { save: "Save draft", publish: "Publish", rollback: "Restore previous version" }
const report = { startedAt: new Date().toISOString(), environment: origin, checkpoints: [], previews: [], headers: {}, storefrontRequests: { north: 0, craft: 0 }, adminCookieOnStorefront: false, externalRequestsAllowed: 0, confirmedWrites: [], errors: [] }
const saveReport = () => writeFileSync(join(__dirname, "design-results.json"), JSON.stringify(report, null, 2) + "\n", "utf8")
let stage = "setup", pending = null
const check = (condition, description) => { if (!condition) throw new Error(description) }
const mark = name => { stage = name; report.checkpoints.push(name); saveReport() }
const testError = error => `${stage}: ${String(error.message).split("\n")[0].replace(/(?:pk_|sk_|eyJ)[A-Za-z0-9_.-]+/g, "[redacted]").slice(0, 250)}`

async function secureContext(browser, admin = false) {
  const context = await browser.newContext({ viewport: { width: 1540, height: 980 }, locale: "en-US", reducedMotion: "reduce", serviceWorkers: "block", acceptDownloads: false })
  context.setDefaultTimeout(9000)
  await context.routeWebSocket("**/*", socket => socket.close())
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method()
    const site = Object.keys(origin).find(site => origin[site] === url.origin)
    if (!site || (!admin && site === "admin")) return route.abort()
    if (site !== "admin") {
      if (admin) {
        report.storefrontRequests[site]++
        if (/(?:^|;\s*)connect\.sid=/.test((await req.allHeaders()).cookie || "") || (await context.cookies(url.origin)).some(cookie => cookie.name === "connect.sid")) {
          report.adminCookieOnStorefront = true; return route.abort()
        }
      }
      if (!["GET", "HEAD"].includes(method)) return route.abort()
      if (/^\/(?:cn|de|us)(?:\/(?:studio-preview|store))?\/?$/.test(url.pathname) || /^\/(?:_next\/static|themes|static|images)\//.test(url.pathname) || url.pathname === "/favicon.ico") return route.continue()
      return route.abort()
    }
    if (method === "GET" || method === "HEAD" || (method === "POST" && ["/auth/user/emailpass", "/auth/session"].includes(url.pathname))) return route.continue()
    if (method === "POST" && url.pathname === `${base}/north` && pending && same(req.postDataJSON(), pending)) return route.continue()
    return route.abort()
  })
  context.on("response", response => {
    const url = new URL(response.url())
    if (/\/(?:cn|de|us)\/studio-preview$/.test(url.pathname) && response.request().resourceType() === "document") {
      const headers = response.headers()
      report.headers[`${url.host}${url.pathname}${url.search}`] = { status: response.status(), frameAncestors: headers["content-security-policy"], robots: headers["x-robots-tag"] }
    }
  })
  return context
}

async function state(context, site) {
  check(site === "north" || site === "craft", "Unknown site")
  const response = await context.request.get(`${origin.admin}${base}/${site}`, { maxRedirects: 0, timeout: 5000 })
  check(response.status() === 200, `State ${site}: HTTP ${response.status()}`)
  const value = await response.json()
  check(Number.isInteger(value.revision) && Object.hasOwn(value, "draft") && Object.hasOwn(value, "published"), "Unexpected state shape")
  return value
}

async function publicHome(context, site) {
  const page = await context.newPage()
  try {
    const response = await page.goto(`${origin[site]}/cn`, { waitUntil: "load" })
    check(response.status() === 200, `Public ${site} HTTP ${response.status()}`)
    await page.locator("h1").waitFor(); check(!(await context.cookies()).some(cookie => cookie.name === "connect.sid"), "Buyer context is not anonymous")
    return await page.evaluate(() => ({ title: document.querySelector("h1").textContent.trim(), brand: document.documentElement.dataset.shopTheme, lang: document.documentElement.lang, heading: [...document.querySelectorAll("main h2")].map(el => el.textContent.trim()), image: document.querySelector("main section img")?.getAttribute("src") ?? null, copy: document.querySelector("main section p")?.textContent.trim() ?? null }))
  } finally { await page.close() }
}

const form = page => page.locator(".studio-fields")
const inputFor = (page, within, name) => within.locator("label.studio-field").filter({ has: page.getByText(name, { exact: true }) }).locator("input,textarea")
async function setFields(page, design) {
  const editor = form(page)
  for (const locale of ["en", "de", "zh"]) {
    await page.locator(".studio-editor-header select").selectOption(locale)
    for (const [field, label] of Object.entries(labels)) {
      stage = `edit ${locale} ${label}`
      const input = inputFor(page, editor, label)
      if (await input.inputValue() !== design.copy[locale][field]) await input.fill(design.copy[locale][field])
    }
  }
  const appearance = editor.locator("details").filter({ has: page.getByText("Artwork & colour", { exact: true }) })
  if (await appearance.getAttribute("open") === null) await appearance.locator("summary").click()
  for (const [label, value] of [["Hero image", design.heroImage], ["Button destination", design.heroHref], ["Accent colour", design.accent]]) {
    stage = `edit artwork ${label}`
    const input = inputFor(page, appearance, label); if (await input.inputValue() !== value) await input.fill(value)
  }
}

async function uiWrite(page, context, action, revision, design) {
  const command = action === "save" ? { action, revision, design } : { action, revision }
  const control = page.locator(".myfy-studio").getByRole("button", { name: buttons[action], exact: true })
  if (action === "rollback" && !await control.isVisible()) await page.locator(".studio-history summary").click()
  if (action !== "save") await control.click()
  const submit = action === "save" ? control : page.getByRole("dialog").getByRole("button", { name: buttons[action], exact: true })
  pending = command
  try {
    const [response] = await Promise.all([page.waitForResponse(res => res.url() === `${origin.admin}${base}/north` && res.request().method() === "POST", { timeout: 12000 }), submit.click()])
    check(response.status() === 200, `Native ${action}: HTTP ${response.status()}`)
    const next = await state(context, "north"); check(next.revision === revision + 1, `Native ${action}: revision not confirmed`)
    report.confirmedWrites.push({ action, revision: next.revision, via: "native interface" }); saveReport(); return next
  } finally { pending = null }
}

async function preview(page, locale, market, width, expected, filename) {
  await page.locator(".studio-editor-header select").selectOption(locale)
  const area = page.locator(".studio-preview")
  await area.locator(".studio-preview-controls select").selectOption(market)
  await area.getByRole("button", { name: width === 390 ? "Mobile" : "Desktop", exact: true }).click()
  const expectedUrl = `${origin.north}/${market}/studio-preview?lang=${locale}`
  await area.getByRole("button", { name: "Expand preview", exact: true }).click()
  try {
    const iframe = page.locator('dialog[open] iframe')
    await page.waitForFunction(expectedUrl => { const el = document.querySelector('dialog[open] iframe'); return el?.src === expectedUrl && el.getAttribute('aria-hidden') === 'false' }, expectedUrl, { timeout: 16000 })
    const frame = await (await iframe.elementHandle()).contentFrame()
    await frame.waitForFunction(({ expected, locale, width }) => {
      const root = document.querySelector('[data-studio-site="north"]'); return root?.lang === locale && root.querySelector("h1")?.textContent === expected && innerWidth === width
    }, { expected, locale, width })
    const hero = frame.locator("section img").first(); await hero.evaluate(image => image.decode())
    await frame.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const observation = await frame.evaluate(() => { const root = document.querySelector('[data-studio-site="north"]'), image = document.querySelector("section img"); return { title: root.querySelector("h1").textContent, locale: root.lang, actualWidth: innerWidth, source: image.getAttribute("src"), naturalWidth: image.naturalWidth, actions: document.querySelectorAll("a,form,button,input").length, robotsMeta: document.querySelector('meta[name="robots"]')?.content, prices: [...root.querySelectorAll("li p")].map(el => el.textContent), canonicalPath: location.pathname } })
    check(observation.source === defaults.heroImage && observation.naturalWidth > 100 && observation.actions === 0 && /noindex/.test(observation.robotsMeta), "Preview image, read-only or robots check failed")
    const amount = market === "de" ? 175 : 1380, currency = market === "de" ? "EUR" : "CNY"
    const formatted = new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount).replace(/\s/g, "")
    check(observation.prices.some(value => value.replace(/\s/g, "").includes(formatted)), `Expected ${currency} ${amount} in actual iframe`)
    const headers = report.headers[new URL(expectedUrl).host + new URL(expectedUrl).pathname + new URL(expectedUrl).search]
    check(headers?.status === 200 && headers.frameAncestors === `frame-ancestors ${origin.admin}` && /noindex/.test(headers.robots), "Missing exact iframe response policies")
    await iframe.screenshot({ path: join(__dirname, filename), animations: "disabled" }); report.previews.push({ market, currency, ...observation, filename }); saveReport()
  } finally { await page.getByRole("dialog").getByRole("button", { name: "Close preview", exact: true }).click() }
}

async function run() {
  check(process.env.STUDIO_LOCAL_UI_PROOF === "1", "Set STUDIO_LOCAL_UI_PROOF=1 only for this dedicated local lab")
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-background-networking", "--disable-sync", "--disable-component-update", "--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] })
  const admin = await secureContext(browser, true), buyer = await secureContext(browser), page = await admin.newPage()
  let original, craft, northHome, craftHome, desired, target, touched = false
  try {
    stage = "native login"; await page.goto(`${origin.admin}/app/site-studio`)
    await page.locator('[name="email"]').fill("owner@studio.test")
    await page.locator('input[type="password"]').fill(readFileSync(process.env.STUDIO_LAB_PASSWORD_FILE || "E:/MyFY-Studio-Lab/admin.password", "utf8").trim())
    const [session] = await Promise.all([page.waitForResponse(res => res.url() === `${origin.admin}/auth/session` && res.request().method() === "POST"), page.getByRole("button", { name: "Continue with Email" }).click()])
    check(session.ok() && (await admin.cookies(origin.admin)).some(cookie => cookie.name === "connect.sid"), "Native admin session not established")
    mark("native login confirmed")
    ;[original, craft, northHome, craftHome] = await Promise.all([state(admin, "north"), state(admin, "craft"), publicHome(buyer, "north"), publicHome(buyer, "craft")])
    check(original.draft !== null, "Empty draft cannot be restored by this interface; no write performed")
    const apiQA = original.draft.copy.en.title.startsWith("Studio QA ") && original.draft.copy.en.description === "A local-only North preview." && original.draft.copy.zh.title === "本地排版验证"
    target = apiQA ? defaults : original.draft
    desired = structuredClone(apiQA ? defaults : original.draft)
    check(desired.sections.includes("hero") && desired.sections.includes("collection"), "Existing personal draft has incompatible sections; no write performed")
    for (const locale of ["en", "zh", "de"]) Object.assign(desired.copy[locale], { title: title[locale], description: description[locale] })
    desired.heroImage = defaults.heroImage
    check(!same(desired, original.draft) && !same(desired, original.published) && northHome.title !== title.zh, "Verification design already present; no write performed")
    report.before = { northRevision: original.revision, craftRevision: craft.revision, publishedNorth: original.published ? "saved publication" : "brand homepage", north: northHome.title, craft: craftHome.title, draftRecovery: apiQA ? "brand defaults replace lab QA draft" : "original draft" }; saveReport()
    await page.locator(".studio-header select").selectOption("en")
    await page.getByRole("link", { name: "Forlz North", exact: true }).click(); await page.waitForURL(url => url.searchParams.get("site") === "north")
    await page.getByRole("link", { name: "Design settings", exact:true }).click(); await form(page).waitFor()
    stage = "edit actual controls"; await setFields(page, desired)
    await preview(page, "zh", "cn", 1280, title.zh, "design-north-zh-desktop.png")
    await preview(page, "de", "de", 390, title.de, "design-north-de-mobile.png")
    await preview(page, "zh", "de", 390, title.zh, "design-north-zh-eur-mobile.png")
    check(same(await state(admin, "north"), original) && same(await publicHome(buyer, "north"), northHome), "Unsaved content leaked")
    mark("live iframe draft only; languages and currencies verified")
    await page.getByRole("link", { name: "Back to site" }).click()
    const dialog = page.getByRole("dialog"); await dialog.getByRole("heading", { name: /Discard unsaved edits.*Forlz North/ }).waitFor()
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
    check(new URL(page.url()).searchParams.get("site") === "north" && await inputFor(page, form(page), "Hero title").inputValue() === title.zh, "Cancel did not keep the North draft")
    mark("unsaved departure cancelled")
    touched = true; const saved = await uiWrite(page, admin, "save", original.revision, desired)
    check(same(saved.draft, desired) && same(saved.published, original.published) && same(await publicHome(buyer, "north"), northHome), "Save affected public homepage")
    mark("native save; anonymous homepage unchanged")
    const published = await uiWrite(page, admin, "publish", saved.revision)
    const live = await publicHome(buyer, "north")
    check(same(published.published, desired) && live.title === title.zh && live.copy === desired.copy.zh.description && live.image === defaults.heroImage, "Confirmed publish did not reach North")
    check(same(await state(admin, "craft"), craft) && same(await publicHome(buyer, "craft"), craftHome), "Craft changed during North publication")
    report.northPublished = { title: live.title, image: live.image, revision: published.revision }; mark("native publish confirmed; only anonymous North changed")
    const restored = await uiWrite(page, admin, "rollback", published.revision)
    check(same(restored.published, original.published) && same(await publicHome(buyer, "north"), northHome), "Native restore did not reinstate previous homepage")
    mark("native restore confirmed on anonymous North")
    await setFields(page, target); const final = await uiWrite(page, admin, "save", restored.revision, target)
    check(same(final.draft, target), "Final draft was not restored")
    await page.getByRole("link", { name: "Forlz Craft", exact: true }).click()
    await page.locator('iframe[src^="http://localhost:4912/"][aria-hidden="false"]').waitFor({ timeout: 16000 })
    mark("logged-in browser also embedded actual Craft")
  } catch (error) {
    report.errors.push(testError(error))
    report.visibleFieldLabels = await page.locator(".studio-fields label.studio-field > span").allTextContents().catch(() => [])
  }
  finally {
    try {
      if (original && touched) {
        let current = await state(admin, "north")
        for (const action of ["rollback", "save"]) {
          const needed = action === "rollback" ? !same(current.published, original.published) : !same(current.draft, target)
          if (!needed) continue
          check(same(current.draft, desired) && (action !== "rollback" || same(current.published, desired)), "Concurrent edit detected; cleanup must not overwrite it")
          const command = action === "rollback" ? { action, revision: current.revision } : { action, revision: current.revision, design: target }
          const response = await admin.request.post(`${origin.admin}${base}/north`, { data: command, maxRedirects: 0, timeout: 6000 })
          check(response.ok(), "Emergency recovery failed"); current = await state(admin, "north"); report.confirmedWrites.push({ action, revision: current.revision, via: "recovery only (not UI evidence)" })
        }
        report.recovered = { revision: current.revision, northPublished: same(current.published, original.published), northDraft: same(current.draft, target), craftState: same(await state(admin, "craft"), craft), northHomepage: same(await publicHome(buyer, "north"), northHome), craftHomepage: same(await publicHome(buyer, "craft"), craftHome) }
        check(Object.entries(report.recovered).filter(([key]) => key !== "revision").every(([, value]) => value === true), "Final verification of recovered state failed")
      }
      check(!report.adminCookieOnStorefront, "Admin cookie present on a storefront request")
    } catch (error) { report.errors.push("Recovery: " + testError(error)) }
    await browser.close(); report.passed = report.errors.length === 0 && !!report.recovered && report.storefrontRequests.north > 0 && report.storefrontRequests.craft > 0
    saveReport(); console.log(JSON.stringify({ passed: report.passed, stage, previews: report.previews.length, writes: report.confirmedWrites, recovered: report.recovered, errors: report.errors }))
    if (!report.passed) process.exitCode = 1
  }
}
run().catch(error => { console.error(testError(error)); process.exitCode = 1 })
