import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { after, before, test } from "node:test"
import { build, normalizePath } from "vite"

const root = resolve(import.meta.dirname, "../../..")
const { chromium } = createRequire(resolve(root, "../storefront/package.json"))("playwright")
const origin = "https://team-owner.test", url = `${origin}/app/team-access`
const sites = [{ id: "north", name: "Forlz North" }, { id: "craft", name: "Forlz Craft" }, { id: "third", name: "Third site" }]
const ada = { id: "employee-1", name: "Ada", email: "ada@example.test", version: 4, grants: [{ siteId: "north", role: "viewer" }, { siteId: "craft", role: "orders" }] }
const bea = { id: "employee-2", name: "Bea", email: "bea@example.test", version: 1, grants: [] }
let browser, assets

before(async () => {
  const entry = normalizePath(resolve(root, "src/admin/team-access/__browser_test_entry__.jsx"))
  const route = normalizePath(resolve(root, "src/admin/routes/team-access/page.tsx"))
  const translations = normalizePath(resolve(root, "src/admin/i18n/index.ts"))
  const bundle = await build({ root, configFile: false, logLevel: "error", publicDir: false, plugins: [{
    name: "in-memory-owner-test", resolveId(id) { if (id === entry) return id }, load(id) {
      if (id === entry) return `import React from 'react'; import {createRoot} from 'react-dom/client';
        import {createBrowserRouter,RouterProvider,Link} from 'react-router-dom'; import i18n from 'i18next';
        import {I18nextProvider} from 'react-i18next'; import Team,{config} from '${route}'; import resources from '${translations}';
        await i18n.init({lng:new URL(location.href).searchParams.get('lng') || 'en',resources,fallbackLng:'en'});
        const label=i18n.t(config.label,{ns:config.translationNs});
        const router=createBrowserRouter([{path:'/team-access',element:<><nav aria-label="Test navigation"><Link to="/team-access">{label}</Link><Link to="/elsewhere">Elsewhere</Link></nav><Team/></>},{path:'/elsewhere',element:<b>Elsewhere</b>}],{basename:'/app'});
        createRoot(document.querySelector('#root')).render(<React.StrictMode><I18nextProvider i18n={i18n}><RouterProvider router={router}/></I18nextProvider></React.StrictMode>);`
    },
  }], build: { write: false, minify: false, target: "esnext", rolldownOptions: { input: entry, output: { entryFileNames: "owner.js", assetFileNames: "[name][extname]" } } } })
  assets = new Map(bundle.output.map(file => [file.fileName, file.type === "chunk" ? file.code : file.source]))
  const edge = process.platform === "win32" && resolve(process.env["ProgramFiles(x86)"] || "C:/Program Files (x86)", "Microsoft/Edge/Application/msedge.exe")
  browser = await chromium.launch({ headless: true, executablePath: process.env.STUDIO_BROWSER_EXECUTABLE || (edge && existsSync(edge) ? edge : undefined) })
})
after(async () => { await browser?.close() })

async function fixture(task, settings = {}) {
  const state = { directory: structuredClone({ sites, employees: [ada, bea] }), reads: 0, saved: [], readStatus: 200, saveStatus: 200, createStatus: 201, ...settings }
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1000, height: 850 } })
  task.after(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  await context.route("**/*", async intercepted => {
    const request = intercepted.request(), target = new URL(request.url())
    const json = (body, status = 200) => intercepted.fulfill({ status, json: body }).catch(() => {})
    if (target.origin !== origin) return intercepted.abort()
    if (target.pathname.startsWith("/app/")) return intercepted.fulfill({ contentType: "text/html", body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/${[...assets.keys()].find(name => name.endsWith('.css'))}"><div id="root"></div><script type="module" src="/owner.js"></script>` })
    if (assets.has(target.pathname.slice(1))) return intercepted.fulfill({ contentType: target.pathname.endsWith(".css") ? "text/css" : "text/javascript", body: assets.get(target.pathname.slice(1)) })
    if (target.pathname === "/admin/myfy/team" && request.method() === "GET") { state.reads++; return json(state.directory, state.readStatus) }
    if (target.pathname === "/admin/myfy/team" && request.method() === "POST") {
      if (state.createStatus !== 201) return json({}, state.createStatus)
      const body = request.postDataJSON()
      assert.ok(Object.keys(body).sort().join() === "email,name,password" && body.password === syntheticPassword)
      const employee = { id: "new-employee", name: body.name, email: body.email, version: 1, grants: [] }
      state.directory.employees.push(employee)
      return json({ id: employee.id }, 201)
    }
    const employee = state.directory.employees.find(row => target.pathname === `/admin/myfy/team/${row.id}`)
    if (request.method() === "POST" && employee) {
      const body = request.postDataJSON()
      state.saved.push({ id: employee.id, ...body })
      if (state.saveStatus !== 200 || body.version !== employee.version) return json({}, state.saveStatus === 200 ? 409 : state.saveStatus)
      employee.version++; employee.grants = body.grants
      return json({ id: employee.id, version: employee.version })
    }
    return intercepted.abort()
  })
  task.after(() => assert.deepEqual(errors, []))
  return { page, state, button: name => page.getByRole("button", { name, exact: true }), role: id => page.getByTestId(`team-role-${id}`), dialog: page.getByRole("dialog") }
}

const syntheticPassword = "example only: owner test"

test("filtering never drops hidden grants; clearing each role revokes all access at the confirmed version", async task => {
  const { page, state, role, button } = await fixture(task)
  await page.goto(url)
  await page.getByRole("heading", { name: "Site access for Ada" }).waitFor()
  assert.equal(await page.getByTestId("team-save").isDisabled(), true)
  assert.equal(await page.getByRole("link", { name: "Employee sign-in" }).getAttribute("href"), "/team")
  assert.equal(await role("third").inputValue(), "")
  await page.getByTestId("team-filter").fill("nOrTh")
  assert.equal(await role("craft").count(), 0)
  await role("north").selectOption("catalog")
  await page.getByTestId("team-save").click(); await page.getByText("Saved access for Ada.").waitFor()
  assert.deepEqual(state.saved, [{ id: ada.id, version: 4, grants: [{ siteId: "north", role: "catalog" }, { siteId: "craft", role: "orders" }] }])
  await page.getByTestId("team-filter").fill("no such site"); await page.getByText("No sites match your search.").waitFor()
  await button("Clear search").click(); await role("north").selectOption(""); await role("craft").selectOption("")
  await page.getByTestId("team-save").click(); await page.getByText("Saved access for Ada.").waitFor()
  assert.deepEqual(state.saved[1], { id: ada.id, version: 5, grants: [] })
  await page.getByText("This employee has no site access.").waitFor()
})

test("dirty changes cannot silently follow an employee switch or be lost on admin navigation", async task => {
  const { page, role, dialog, button } = await fixture(task)
  await page.goto(url); await role("north").selectOption("orders"); await role("north").selectOption("viewer")
  assert.equal(await page.getByTestId("team-save").isDisabled(), true)
  await role("north").selectOption("orders")
  const selector = page.getByTestId("team-employee")
  await selector.selectOption(bea.id); await dialog.waitFor(); await button("Keep editing").click()
  assert.equal(await selector.inputValue(), ada.id); assert.equal(await role("north").inputValue(), "orders")
  await page.getByRole("link", { name: "Elsewhere" }).click(); await dialog.waitFor(); await button("Keep editing").click()
  assert.equal(new URL(page.url()).pathname, "/app/team-access")
  await selector.selectOption(bea.id); await dialog.waitFor(); await button("Discard and continue").click()
  await page.getByRole("heading", { name: "Site access for Bea" }).waitFor(); assert.equal(await role("north").inputValue(), "")
  await selector.selectOption(ada.id); assert.equal(await role("north").inputValue(), "viewer")
})

test("concurrent edits retain the local draft but cannot overwrite a newer saved version", async task => {
  const { page, state, role, button, dialog } = await fixture(task)
  await page.goto(url); await role("third").selectOption("orders")
  state.directory.employees[0].version = 5; state.directory.employees[0].grants = [{ siteId: "north", role: "catalog" }]
  await page.getByTestId("team-save").click(); await page.getByRole("alert").getByText(/changed since you opened/).waitFor()
  assert.equal(await role("third").inputValue(), "orders"); assert.equal(await page.getByTestId("team-save").isDisabled(), true)
  await button("Reload latest access").click(); await dialog.waitFor(); await button("Keep editing").click()
  assert.equal(await role("third").inputValue(), "orders")
  await button("Reload latest access").click(); await button("Discard and continue").click()
  await page.waitForFunction(() => document.querySelector('[data-testid="team-role-north"]')?.value === 'catalog')
  assert.equal(await role("third").inputValue(), ""); assert.equal(state.saved.length, 1)
  await role("third").selectOption("viewer"); await page.getByTestId("team-save").click(); await page.getByText("Saved access for Ada.").waitFor()
  assert.equal(state.saved[1].version, 5)
})

test("creates without mail or grants and clears the password even after an email conflict", async task => {
  const { page, state, role, button, dialog } = await fixture(task, { directory: { sites, employees: [] }, createStatus: 409 })
  await page.goto(url); await page.getByText("No employees yet.").waitFor(); await button("Add employee").click()
  await dialog.getByText(/No invitation email/).waitFor()
  await dialog.getByLabel("Name", { exact: true }).fill("  Kai  "); await dialog.getByLabel("Email", { exact: true }).fill("Kai@Example.test")
  const password = dialog.getByLabel("Password", { exact: true }); assert.equal(await password.getAttribute("type"), "password")
  await password.fill(syntheticPassword); await button("Create employee").click()
  await dialog.getByRole("alert").getByText(/email is already/).waitFor(); assert.ok((await password.inputValue()).length === 0)
  state.createStatus = 201; await password.fill(syntheticPassword); await button("Create employee").click()
  await page.getByRole("heading", { name: "Site access for Kai" }).waitFor(); assert.equal(await role("north").inputValue(), "")
  assert.deepEqual(state.directory.employees[0], { id: "new-employee", name: "Kai", email: "kai@example.test", version: 1, grants: [] })
  await button("Add employee").click(); assert.ok((await password.inputValue()).length === 0); await button("Cancel").click()
  assert.ok(!(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href, document.body.innerText]))).includes(syntheticPassword))
})

test("uses workspace preferences and translated native navigation; handles a registry with no sites", async task => {
  const { page, button } = await fixture(task, { directory: { sites: [], employees: [bea] } })
  await page.goto(`${url}?lng=de`)
  await page.getByRole("heading", { name: "Teamzugriff", exact: true }).waitFor()
  await page.getByRole("link", { name: "Teamzugriff", exact: true }).waitFor()
  await page.getByText("Es sind noch keine Websites verfügbar.").waitFor()
  const language = page.getByTestId("team-language").locator("select")
  await language.selectOption("zh"); await page.getByRole("heading", { name: "团队权限", exact: true }).waitFor()
  await button("添加员工").click(); await page.getByRole("dialog").getByLabel("密码", { exact: true }).waitFor(); await button("取消").click()
  await page.setViewportSize({ width: 375, height: 720 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.goto(`${url}?lng=zhCN`); await page.getByRole("link", { name: "团队权限", exact: true }).waitFor()
  await language.selectOption("en"); await page.getByRole("heading", { name: "Team access", exact: true }).waitFor()
  await page.reload(); await page.getByRole("heading", { name: "Team access", exact: true }).waitFor()
})

test("disabled or unauthorized reads and writes hide every owner control and employee handoff", async task => {
  const { page, state, role } = await fixture(task)
  for (const status of [404, 401, 403]) {
    state.readStatus = status; await page.goto(url)
    await page.getByRole("alert").getByText("Team access is not available for this account.").waitFor()
    assert.equal(await page.getByTestId("team-add").count(), 0)
    assert.equal(await page.getByTestId("team-employee").count(), 0)
    assert.equal(await page.locator('a[href="/team"]').count(), 0)
  }
  state.readStatus = 200; await page.getByRole("button", { name: "Try again" }).click(); await role("north").selectOption("orders")
  state.saveStatus = 403; await page.getByTestId("team-save").click()
  await page.getByRole("alert").getByText("Team access is not available for this account.").waitFor()
  assert.equal(await page.getByTestId("team-save").count(), 0); assert.equal(await page.getByTestId("team-add").count(), 0)
})
