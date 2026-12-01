import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { test } from "node:test"
import { build, normalizePath } from "vite"

const require = createRequire(import.meta.url)
const root = resolve(import.meta.dirname, "../../..")
const { chromium } = createRequire(resolve(root, "../storefront/package.json"))("playwright")
const admin = "https://admin.studio.test"
const descriptors = ["north", "craft"].map(id => ({ id, name: `Forlz ${id === "north" ? "North" : "Craft"}`, channelId: `sc_${id}`, storefrontUrl: `https://${id}.studio.test` }))

async function assets() {
  const entry = normalizePath(resolve(root, "src/admin/site-studio/__browser_test_entry__.jsx"))
  const dashboard = normalizePath(resolve(root, "src/admin/routes/site-studio/page.tsx"))
  const design = normalizePath(resolve(root, "src/admin/routes/site-studio/design/page.tsx"))
  const output = await build({ root, configFile: false, logLevel: "error", publicDir: false, plugins: [{
    name: "in-memory-site-studio-test", resolveId(id) { if (id === entry) return id }, load(id) {
      if (id === entry) return `import React from 'react'; import { createRoot } from 'react-dom/client';
        import { createBrowserRouter, RouterProvider } from 'react-router-dom';
        import i18next from 'i18next'; import { I18nextProvider } from 'react-i18next'; import Studio from '${dashboard}'; import Design from '${design}';
        await i18next.init({lng:'en',resources:{en:{translation:{}}}});
        const router=createBrowserRouter([{path:'/site-studio',element:<Studio/>},{path:'/site-studio/design',element:<Design/>},{path:'*',element:<div>Native detail</div>}],{basename:'/app'});
        createRoot(document.getElementById('root')).render(<React.StrictMode><I18nextProvider i18n={i18next}><RouterProvider router={router}/></I18nextProvider></React.StrictMode>);`
    },
  }], build: { write: false, minify: false, target: "esnext", rolldownOptions: { input: entry, output: { entryFileNames: "studio.js", assetFileNames: "[name][extname]" } } } })
  return new Map(output.output.map(file => [file.fileName, file.type === "chunk" ? file.code : file.source]))
}

test("isolated browser: site selection, revisioned edits, channel views, registered preview, failures and three UI languages", { timeout: 90000 }, async () => {
  const bundle = await assets()
  const edge = process.platform === "win32" && resolve(process.env["ProgramFiles(x86)"] || "C:/Program Files (x86)", "Microsoft/Edge/Application/msedge.exe")
  const browser = await chromium.launch({ headless: true, executablePath: process.env.STUDIO_BROWSER_EXECUTABLE || (edge && existsSync(edge) ? edge : undefined) })
  try {
    const context = await browser.newContext({ viewport: { width: 1260, height: 860 }, serviceWorkers: "block" })
    const page = await context.newPage()
    page.setDefaultTimeout(5000)
    const errors = [], traffic = [], posts = [], created = []
    page.on("pageerror", error => errors.push(error.message))
    const states = Object.fromEntries(descriptors.map(({ id }) => [id, { revision: 0, draft: null, published: null, canRollback: false }]))
    let failSave = false, badRegistry = false, wrongRows = false, releaseSearch, markSearch, pauseWrite = null, releaseCreate, markCreate
    const searchStarted = new Promise(resolve => { markSearch = resolve })
    const delayedSearch = new Promise(resolve => { releaseSearch = resolve })
    await context.route("**/*", async route => {
      const url = new URL(route.request().url())
      const json = (body, status = 200) => route.fulfill({ status, json: body }).catch(() => {})
      if (url.origin === admin && url.pathname.startsWith("/app/")) return route.fulfill({ contentType: "text/html", body: `<html><head><link rel="stylesheet" href="/${[...bundle.keys()].find(name => name.endsWith('.css'))}"></head><body><div id="root"></div><script type="module" src="/studio.js"></script></body></html>` })
      if (url.origin === admin && bundle.has(url.pathname.slice(1))) return route.fulfill({ contentType: url.pathname.endsWith(".css") ? "text/css" : "text/javascript", body: bundle.get(url.pathname.slice(1)) })
      const store = descriptors.find(item => item.storefrontUrl === url.origin)
      if (url.origin === 'https://other.studio.test') return route.fulfill({ contentType: 'text/html', body: 'Unregistered preview document' })
      if (store && /\/(?:us|de|cn)\/studio-preview$/.test(url.pathname)) return route.fulfill({ contentType: "text/html", body: `<body><output id="draft"></output><script>
        addEventListener('message',event=>{if(event.origin==='${admin}'&&event.source===parent&&event.data.type==='myfy.studio.design'&&event.data.site==='${store.id}')document.getElementById('draft').textContent=event.data.design.copy[event.data.locale].title;});
        parent.postMessage({type:'myfy.studio.ready',site:'${store.id}'},'${admin}');</script></body>` })
      if (url.origin !== admin || !url.pathname.startsWith("/admin/")) return route.abort()
      traffic.push(url)
      if (url.pathname === "/admin/myfy/site-studio") return json({ sites: badRegistry ? descriptors.map(item => ({ ...item, channelId: null })) : descriptors })
      if (url.pathname === '/admin/myfy/site-studio/craft/products' && route.request().method() === 'POST') {
        const body = route.request().postDataJSON(); created.push(body); markCreate?.()
        if (body.title === 'Unconfirmed craft') return json({}, 502)
        await new Promise(resolve => { releaseCreate = resolve }); return json({id:'prod_craft_draft'}, 200)
      }
      const site = descriptors.find(item => url.pathname === `/admin/myfy/site-studio/${item.id}`)
      if (site) {
        const state = states[site.id]
        if (route.request().method() === "GET") return json(state)
        const command = route.request().postDataJSON()
        if (pauseWrite) { const queued = pauseWrite; pauseWrite = null; await queued }
        posts.push({ site: site.id, command })
        if (failSave) { failSave = false; state.revision++; return json({ message: "Revision changed" }, 409) }
        assert.equal(command.revision, state.revision)
        if (command.action === "save") state.draft = command.design
        else if (command.action === "publish") { assert.deepEqual(Object.keys(command).sort(), ["action", "revision"]); state.published = state.draft; state.canRollback = true }
        else if (command.action === "rollback") { state.published = null; state.canRollback = false }
        state.revision++
        return json(state)
      }
      const keys = url.searchParams.getAll("sales_channel_id[]")
      assert.equal(keys.length, 1)
      const channel = keys[0]
      if (url.pathname === "/admin/orders") return json({ orders: [], count: 0 })
      if (url.pathname !== "/admin/products") return route.abort()
      const query = url.searchParams.get("q")
      if (query === "slow") { markSearch(); await delayedSearch }
      const offset = +url.searchParams.get("offset")
      const row = { id: `prod_${channel}_${offset}`, title: `${channel} lamp ${offset + 1}`, status: "published", sales_channels: wrongRows ? [{ id: "other" }] : [{ id: channel }, { id: "shared" }] }
      return json({ products: query && query !== "slow" ? [] : [row], count: query && query !== "slow" ? 0 : 21 })
    })
    const button = name => page.getByRole("button", { name, exact: true })
    const link = name => page.getByRole("link", { name, exact: true })
    const dialog = () => page.getByRole("dialog")
    await page.goto(`${admin}/app/site-studio`)
    await page.getByText("Choose a site to begin").waitFor()
    assert.ok(traffic.every(url => url.pathname === "/admin/myfy/site-studio"))
    await link("Forlz North").click()
    await link("sc_north lamp 1").waitFor()
    assert.equal(await page.locator("iframe, .studio-editor").count(), 0)
    await link("Design settings").click(); await page.waitForURL(url => url.pathname.endsWith("/site-studio/design"))
    await page.getByRole("region", { name: "Forlz North · Homepage editor", exact: true }).waitFor()
    assert.equal(await page.locator(".studio-tabs, .studio-switcher, .studio-commerce").count(), 0)
    const title = page.getByLabel("Hero title", { exact: true })
    await title.fill("Unsaved North")
    await page.frameLocator("iframe").getByText("Unsaved North").waitFor()
    await link("Back to site").click()
    await dialog().getByText("Discard unsaved edits for Forlz North?").waitFor()
    await dialog().getByRole("button", { name: "Cancel" }).click()
    assert.equal(await title.inputValue(), "Unsaved North")
    await link("Back to site").click(); await dialog().getByRole("button", { name: "Discard and continue" }).click()
    await link("Forlz Craft").click(); await link("Design settings").click()
    await page.waitForFunction(() => document.querySelector('.myfy-studio[data-site="craft"] input')?.value === "Tactile ceramics & warm evening glow")
    assert.equal(posts.length, 0)
    await page.getByLabel("Preview market").selectOption("de"); await page.getByLabel("Content language").selectOption("zh")
    await page.waitForFunction(() => document.querySelector('iframe')?.src.endsWith('/de/studio-preview?lang=zh'))
    await title.fill("工作室灯光")
    await page.frameLocator("iframe").getByText("工作室灯光").waitFor()
    const frame = page.frames().find(item => item.url().includes("/de/studio-preview?lang=zh"))
    assert.equal(await frame.evaluate(() => window.innerWidth), 1280)
    await button("Mobile").click(); assert.equal(await frame.evaluate(() => window.innerWidth), 390)
    await frame.goto('https://other.studio.test/unknown'); await page.locator('iframe').waitFor({state:'hidden',timeout:1000})
    assert.equal(await page.getByText('Connected to storefront', {exact:true}).count(), 0)
    await button('Try again').waitFor({ timeout: 14000 }); await button('Try again').click(); await page.frameLocator('iframe').getByText('工作室灯光').waitFor()
    await button("Expand preview").click(); await dialog().frameLocator("iframe").getByText("工作室灯光").waitFor(); await button("Close preview").click()
    await button("Save draft").click(); await page.getByText("Draft saved for Forlz Craft. The live homepage is unchanged.").waitFor()
    await button("Publish").click(); await dialog().getByText("Publish to Forlz Craft?").waitFor(); assert.equal(posts.length, 1)
    await dialog().getByRole("button", { name: "Publish", exact: true }).click(); await page.getByText("The saved homepage has been published to Forlz Craft.").waitFor()
    await page.getByText("Version history", { exact: true }).click(); await button("Restore previous version").click(); await dialog().getByRole("button", { name: "Restore previous version" }).click()
    await page.getByText("Previous homepage restored for Forlz Craft. Your saved draft is still available.").waitFor()
    assert.deepEqual(posts.map(post => post.site), ["craft", "craft", "craft"])
    let finishWrite
    pauseWrite = new Promise(resolve => { finishWrite = resolve }); failSave = true
    await button('Publish').click(); await dialog().getByRole('button', { name:'Publish', exact:true }).click()
    await link('Back to site').click(); await dialog().getByText(/Waiting for the server/).waitFor(); finishWrite()
    await page.getByText(/This site has a newer revision/).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('site'), 'craft')
    await button('Load latest revision').click(); await page.getByText('Version history', { exact:true }).click(); await page.getByText(/Revision 4/).waitFor()
    await title.fill("Conflict kept locally"); failSave = true; await button("Save draft").click()
    await page.getByText(/This site has a newer revision/).waitFor(); assert.ok(await button("Publish").isDisabled()); assert.ok(await button("Save draft").isDisabled())
    assert.equal(await title.inputValue(), "Conflict kept locally"); await button("Load latest revision").click(); await dialog().getByRole("button", { name: "Discard and continue" }).click()
    await page.getByText('Version history', { exact:true }).click(); await page.getByText(/Revision 5/).waitFor()
    await link("Back to site").click(); await link("sc_craft lamp 1").waitFor(); await page.getByText("Shared product", { exact: true }).waitFor()
    assert.equal(await link("Manage in Medusa").getAttribute("href"), "/app/products?sales_channel_id=sc_craft")
    await button("Next").click(); await link("sc_craft lamp 21").waitFor()
    await page.getByRole("searchbox").fill("slow"); await button("Search").click(); await searchStarted
    await link("Forlz North").click(); await link("sc_north lamp 1").waitFor(); releaseSearch(); assert.equal(await page.getByText(/sc_craft lamp/).count(), 0)
    await page.getByRole("searchbox").fill("none"); await button("Search").click(); await page.getByText("No matches in this channel.").waitFor()
    await link("Orders").click(); await page.getByText("No orders have been placed through this channel.").waitFor()
    await page.getByLabel("Studio language").selectOption("zh"); await page.getByRole("heading", { name: "站点工作台" }).waitFor()
    await page.getByLabel("工作台语言").selectOption("de"); await page.getByRole("heading", { name: "Website-Studio" }).waitFor()
    await page.setViewportSize({ width: 390, height: 820 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await page.goto(`${admin}/app/site-studio?site=craft&tab=products`); await link("sc_craft lamp 1").waitFor()
    await page.setViewportSize({ width: 1260, height: 860 }); await page.getByLabel("Studiosprache").selectOption("en")
    await button('Create a draft for this site').click(); await dialog().getByText('Create a product draft for Forlz Craft').waitFor()
    await dialog().getByLabel('Product title').fill('Unconfirmed craft'); await button('Create draft').click()
    await dialog().getByRole('alert').getByText(/Creation was not confirmed/).waitFor(); assert.equal(created.length,1)
    await button('Search this site').click(); await page.getByText('No matches in this channel.').waitFor(); assert.equal(created.length,1)
    await link('Forlz North').click(); await link('Forlz Craft').click()
    await button('Create a draft for this site').click(); await dialog().getByLabel('Product title').fill('  Local craft draft  ')
    const startedCreate = new Promise(resolve => { markCreate = resolve })
    await dialog().locator('form').evaluate(form => { form.requestSubmit(); form.requestSubmit() }); await startedCreate
    assert.ok(await button('Create draft').isDisabled()); assert.ok(await dialog().getByRole('button', {name:'Cancel'}).isDisabled())
    await page.evaluate(()=>history.back()); await page.waitForURL(url=>url.searchParams.get('site')==='craft'); await page.keyboard.press('Escape')
    await dialog().getByText('Create a product draft for Forlz Craft').waitFor(); releaseCreate()
    await page.waitForURL(url=>url.pathname==='/app/products/prod_craft_draft'); assert.deepEqual(created, [{title:'Unconfirmed craft'},{title:'Local craft draft'}])
    await page.goBack(); await link('sc_craft lamp 1').waitFor()
    wrongRows = true; await link("Forlz North").click(); await page.getByRole("alert").getByText(/Could not load verified data/).waitFor()
    assert.equal(await page.getByText(/lamp 1/).count(), 0)
    badRegistry = true; const before = traffic.filter(url => url.pathname === "/admin/products").length
    await page.reload(); await page.getByRole("alert").getByText(/Site management is locked/).waitFor(); assert.equal(traffic.filter(url => url.pathname === "/admin/products").length, before)
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})
