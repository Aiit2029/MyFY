const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { createRequire } = require('node:module')
const repo = path.resolve(__dirname, '../../..')
const { chromium } = createRequire(path.join(repo, 'storefront/package.json'))('playwright')
const origin = 'http://127.0.0.1:4910'
const credentials = process.env.STUDIO_LAB_PASSWORD_FILE || 'E:/MyFY-Studio-Lab/admin.password'

async function run() {
  const edge = path.resolve(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe')
  const browser = await chromium.launch({ headless: true, executablePath: process.env.STUDIO_BROWSER_EXECUTABLE || (process.platform === 'win32' ? edge : undefined) })
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 990 }, locale: 'en-US', colorScheme: 'light', serviceWorkers: 'block' })
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    const evidence = { target: 'Real loopback Medusa admin and isolated test data; no mocked network responses.', verifiedAt: new Date().toISOString(), browser: browser.version(),
      credentials: 'Native admin login; session cookie. Credentials and identifiers omitted.', app: '/app/site-studio', scopes: {}, languages: [], nativeDetails: [], files: [], commerceWrites: 0 }
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url()), method = request.method()
      if (url.origin !== origin) return route.abort()
      if (method === 'GET' || method === 'HEAD' || (method === 'POST' && ['/auth/user/emailpass', '/auth/session'].includes(url.pathname))) return route.continue()
      evidence.commerceWrites++
      return route.abort()
    })
    const studio = page.locator('.myfy-studio')
    const capture = async (locator, filename, mask = []) => {
      await locator.screenshot({ path: path.join(__dirname, filename), mask: [studio.locator('.studio-channel code'), ...mask], maskColor: '#777783', animations: 'disabled' })
      evidence.files.push(filename)
    }
    await page.goto(`${origin}/app/login`)
    await page.locator('[name=email]').fill('owner@studio.test')
    await page.locator('input[type=password]').fill((await fs.readFile(credentials, 'utf8')).trim())
    const sessionResponse = page.waitForResponse(res => new URL(res.url()).pathname === '/auth/session' && res.request().method() === 'POST')
    await page.getByRole('button', { name: 'Continue with Email' }).click()
    const session = await sessionResponse
    assert.equal(session.status(), 200, 'native login session')
    assert.ok((await session.headerValues('set-cookie')).length, 'local session cookie was issued')
    const registry = await context.request.get(`${origin}/admin/myfy/site-studio`, { maxRedirects: 0 })
    assert.equal(registry.status(), 200, 'authenticated session can read site registry')
    const { sites } = await registry.json()
    assert.equal(sites.length, 2)
    assert.equal(new Set(sites.map(site => site.channelId)).size, 2)
    await page.goto(`${origin}/app/site-studio`)
    await studio.getByRole('heading', { name: 'Choose a site to begin' }).waitFor()
    evidence.explicitChoiceBeforeUse = true
    const seen = { north: {}, craft: {} }
    async function openList(site, kind, operation, locale, captureList) {
      const descriptor = sites.find(item => item.id === site)
      const pending = page.waitForResponse(res => {
        const url = new URL(res.url())
        return url.pathname === `/admin/${kind}` && url.searchParams.get('sales_channel_id[]') === descriptor.channelId && url.searchParams.get('fields')?.includes(kind === 'products' ? 'sales_channels.id' : 'sales_channel_id')
      })
      await operation()
      const response = await pending
      assert.equal(response.status(), 200, `authenticated ${kind} response`)
      const data = await response.json(), rows = data[kind]
      assert.ok(rows.length > 0, `local fixtures contain ${site} ${kind}`)
      assert.equal(rows.every(row => kind === 'products' ? row.sales_channels.some(item => item.id === descriptor.channelId) : row.sales_channel_id === descriptor.channelId), true)
      const list = page.locator(`.myfy-studio[data-site="${site}"] table tbody tr`)
      await list.first().waitFor()
      assert.equal(await list.count(), rows.length)
      const renderedLinks = await list.locator('td:first-child a').evaluateAll(items => items.map(item => item.getAttribute('href')))
      assert.deepEqual(renderedLinks, rows.map(row => `/app/${kind}/${row.id}`))
      const configureLanguage = studio.locator('.studio-header select')
      await configureLanguage.selectOption(locale)
      await page.locator(`.myfy-studio[lang="${locale}"]`).waitFor()
      if (!evidence.languages.includes(locale)) evidence.languages.push(locale)
      if (captureList) await capture(studio, `admin-${site}-${kind}-${locale}.png`, kind === 'orders' ? [list.locator('td:first-child a')] : [])
      const summary = evidence.scopes[site] ||= {}
      summary[kind] = { apiStatus: response.status(), count: data.count, rendered: rows.length, channelCheckedOnEveryRow: true }
      seen[site][kind] = new Set(rows.map(row => row.id))
      if (kind === 'products') {
        const shared = rows.filter(row => row.sales_channels.some(item => item.id !== descriptor.channelId)).length
        assert.equal(await list.locator('.studio-badge').count(), shared)
        summary.products.sharedRows = shared
      }
      const management = new URL(await studio.locator('.studio-section-head a').getAttribute('href'), origin)
      assert.equal(management.pathname, `/app/${kind}`); assert.equal(management.searchParams.get('sales_channel_id'), descriptor.channelId)
      summary[kind].nativeManagementLinkPreservesChannel = true
      return list
    }
    const to = (site, kind) => page.goto(`${origin}/app/site-studio?site=${site}&tab=${kind}`)
    const bySite = name => studio.getByRole('link', { name, exact: true })
    const tab = kind => studio.locator(`.studio-tabs a[href*="tab=${kind}"]`)
    const openNativeList = async (site, kind) => {
      const descriptor = sites.find(item => item.id === site)
      const observed = page.waitForResponse(response => {
        const url = new URL(response.url())
        return url.pathname === `/admin/${kind}` && [...url.searchParams].some(([key, value]) => /^sales_channel_id(?:\[\d*\])?$/.test(key) && value === descriptor.channelId)
      })
      await studio.locator('.studio-section-head a').click()
      await page.waitForURL(url => url.pathname === `/app/${kind}` && url.searchParams.get('sales_channel_id') === descriptor.channelId)
      const response = await observed
      assert.equal(response.status(), 200, 'native dashboard applied a real sales-channel filter')
      const data = await response.json()
      assert.equal(data.count, seen[site][kind].size)
      assert.deepEqual(new Set(data[kind].map(row => row.id)), seen[site][kind])
      evidence.scopes[site][kind].nativePageReturnedSameScopedRecords = true
      await page.locator('.myfy-studio-shortcut').waitFor()
    }
    await openList('north', 'products', () => to('north', 'products'), 'en', true)
    const northSearch = studio.getByRole('searchbox')
    await northSearch.fill('no-match-for-site-studio-qa')
    await studio.getByRole('button', { name: 'Search', exact: true }).click()
    await studio.getByText('No matches in this channel.').waitFor()
    await openList('north', 'products', () => studio.getByRole('button', { name: 'Clear search' }).click(), 'en', false)
    evidence.searchAndReset = true
    await openNativeList('north', 'products'); await page.goBack(); await studio.locator('table tbody tr').first().waitFor()
    await openList('craft', 'products', () => bySite('Forlz Craft').click(), 'zh', true)
    const detail = async kind => {
      const recordLink = studio.locator('table tbody tr').first().locator('td:first-child a')
      const text = await recordLink.textContent(), href = await recordLink.getAttribute('href')
      await recordLink.click()
      await page.waitForURL(url => url.pathname === href)
      const heading = page.getByRole('heading', { name: text, exact: true }).first()
      await heading.waitFor()
      if (kind === 'products') await capture(heading.locator('..'), 'admin-native-product-heading.png')
      evidence.nativeDetails.push({ route: `/app/${kind}/[redacted]`, matchingRecordHeading: true })
      await page.goBack()
      await studio.locator('table tbody tr').first().waitFor()
    }
    await detail('products')
    await openList('craft', 'orders', () => tab('orders').click(), 'de', true)
    await detail('orders')
    await openList('north', 'orders', () => bySite('Forlz North').click(), 'en', true)
    assert.ok([...seen.north.products].some(id => !seen.craft.products.has(id)))
    assert.ok([...seen.craft.products].some(id => !seen.north.products.has(id)))
    assert.ok([...seen.north.orders].every(id => !seen.craft.orders.has(id)))
    evidence.siteSwitchIsolation = { exclusiveProductsOnBothSides: true, distinctOrderSets: true }
    await openNativeList('north', 'orders')
    const shortcut = page.locator('.myfy-studio-shortcut'); await shortcut.waitFor()
    await capture(shortcut, 'admin-native-list-shortcuts.png')
    await openList('craft', 'orders', () => shortcut.getByRole('link', { name: 'Forlz Craft' }).click(), 'de', false)
    evidence.nativeListAndReturn = true
    await page.goto(`${origin}/app/site-studio?tab=orders`)
    await page.waitForURL(url => url.searchParams.get('site') === 'craft')
    await page.locator('.myfy-studio[data-site="craft"] table tbody tr').first().waitFor()
    evidence.rememberedSiteAndCanonicalUrl = true
    await page.setViewportSize({ width: 390, height: 840 })
    assert.ok(await studio.evaluate(element => element.scrollWidth <= element.clientWidth + 1), 'workspace fits narrow layout')
    assert.ok(await studio.locator('tbody tr:first-child td:nth-child(n+3)').evaluateAll(cells => cells.every(cell => {
      const range = document.createRange(); range.selectNodeContents(cell); return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size === 1
    })), 'date and currency stay legible on a narrow German order list')
    await studio.locator('table').scrollIntoViewIfNeeded()
    await capture(studio.locator('.studio-commerce'), 'admin-mobile-craft-orders-de.png', [studio.locator('tbody td:first-child a')])
    assert.equal(evidence.commerceWrites, 0, 'zero non-authentication writes attempted')
    await fs.writeFile(path.join(__dirname, 'admin-results.json'), `${JSON.stringify(evidence, null, 2)}\n`, 'utf8')
    console.log('Read-only admin UI verification passed:', evidence.files.length, 'redacted captures;', evidence.languages.join(', '))
  } finally { await browser.close() }
}

run().catch(error => { console.error(error.name, String(error.message).split('\n')[0].replace(/(?:order|ord|prod|sc|user)_[a-z\d_-]+/gi, '[redacted]')); process.exitCode = 1 })
