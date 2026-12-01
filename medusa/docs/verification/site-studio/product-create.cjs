const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { createRequire } = require('node:module')
const { chromium } = createRequire(path.resolve(__dirname, '../../../storefront/package.json'))('playwright')
const origin = 'http://127.0.0.1:4910'
const lab = 'E:/MyFY-Studio-Lab'
const createPath = '/admin/myfy/site-studio/craft/products'
const check = (value, hint) => { if (!value) throw new Error(hint) }
const productId = value => typeof value === 'string' && /^prod_[a-z0-9]{20,36}$/i.test(value)

async function run() {
  check(process.argv.length === 3 && process.argv[2] === '--run-local-draft', 'Opt in explicitly: --run-local-draft (one disposable Craft draft on the loopback lab only).')
  const started = Date.now(), title = `Studio QA Craft ${randomUUID()}`
  const fixture = JSON.parse(await fs.readFile(path.join(lab, 'shops.json'), 'utf8'))
  const ids = ['north', 'craft']
  check(ids.every(site => /^sc_[a-z0-9]+$/i.test(fixture[site]?.channel) && typeof fixture[site].key === 'string') && fixture.north.channel !== fixture.craft.channel, 'Expected two local lab fixture channels')
  const edge = path.resolve(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe')
  const browser = await chromium.launch({ headless: true, executablePath: process.platform === 'win32' ? edge : undefined })
  let createdId, attempts = 0, armed = false, cleaned = false
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', locale: 'en-US' })
    const page = await context.newPage(); page.setDefaultTimeout(12000)
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url()), method = request.method()
      if (url.origin !== origin || url.username || url.password) return route.abort()
      if (method === 'GET' || method === 'HEAD' || (method === 'POST' && ['/auth/user/emailpass', '/auth/session'].includes(url.pathname))) return route.continue()
      if (armed && attempts === 0 && method === 'POST' && url.pathname === createPath && !url.search) {
        const body = request.postDataJSON()
        if (body && Object.keys(body).length === 1 && body.title === title) { attempts++; armed = false; return route.continue() }
      }
      return route.abort()
    })
    async function get(route, params, expected = 200) {
      const response = await context.request.get(`${origin}${route}`, { params, maxRedirects: 0, timeout: 12000 })
      check(response.status() === expected, `Unexpected GET status ${response.status()} (expected ${expected})`)
      return expected === 200 ? response.json() : null
    }
    async function verifyInstance() {
      const { sites } = await get('/admin/myfy/site-studio')
      check(sites?.length === 2 && ids.every((site, index) => sites.some(item => item.id === site && item.channelId === fixture[site].channel && [`http://127.0.0.1:${4911 + index}`, `http://localhost:${4911 + index}`].includes(item.storefrontUrl))), 'Running Medusa does not match both private, local-only fixture channels and storefront origins')
      check((await get('/admin/users/me', { fields: 'id,email' })).user?.email === 'owner@studio.test', 'Expected the isolated lab test owner')
    }
    async function lookup(site) {
      const params = { q: title, fields: 'id,title,status,sales_channels.id', limit: 10 }
      if (site) params['sales_channel_id[]'] = fixture[site].channel
      const data = await get('/admin/products', params)
      check(Array.isArray(data.products) && data.count === data.products.length, 'Product query incomplete')
      return data.products
    }
    async function orders() {
      const value = await get('/admin/orders', { fields: 'id,updated_at', limit: 100 })
      check(Array.isArray(value.orders) && value.count === value.orders.length && value.count <= 100, 'Cannot verify this isolated order set')
      return value.orders.map(order => `${order.id}:${order.updated_at}`).sort().join('|')
    }
    async function confirmOwnedDraft() {
      check(attempts === 1 && productId(createdId), 'No unambiguous draft identity from this run; no deletion permitted')
      await verifyInstance()
      const { product } = await get(`/admin/products/${createdId}`, { fields: 'id,title,status,created_at,sales_channels.id,variants.id' })
      check(product?.id === createdId && product.title === title && product.status === 'draft', 'Exact product, unique QA title and draft status required')
      check(Number.isFinite(Date.parse(product.created_at)) && Date.parse(product.created_at) >= started - 5000 && Date.parse(product.created_at) <= Date.now() + 5000, 'Draft not created during this test')
      check(Array.isArray(product.variants) && product.variants.length === 0 && product.sales_channels?.length === 1 && product.sales_channels[0].id === fixture.craft.channel, 'Expected only Craft and no purchasable variant')
      const [all, craft, north] = await Promise.all([lookup(), lookup('craft'), lookup('north')])
      check(all.length === 1 && craft.length === 1 && north.length === 0 && all[0].id === createdId && craft[0].id === createdId, 'Draft identity or channel scope is ambiguous')
    }
    await page.goto(`${origin}/app/login`)
    await page.locator('[name=email]').fill('owner@studio.test')
    await page.locator('input[type=password]').fill((await fs.readFile(path.join(lab, 'admin.password'), 'utf8')).trim())
    const loggedIn = page.waitForResponse(response => new URL(response.url()).pathname === '/auth/session' && response.status() === 200)
    await page.getByRole('button', { name: 'Continue with Email' }).click(); await loggedIn
    await verifyInstance()
    const beforeOrders = await orders()
    check((await lookup()).length === 0, 'Unique title is already in use; stopped before write')
    await page.goto(`${origin}/app/site-studio?site=craft&tab=products`)
    const studio = page.locator('.myfy-studio[data-site="craft"]')
    await studio.locator('.studio-header select').selectOption('en')
    await studio.getByRole('button', { name: 'Create a draft for this site' }).click()
    const dialog = page.getByRole('dialog', { name: 'Create a product draft for Forlz Craft' })
    await dialog.getByLabel('Product title').fill(title)
    await verifyInstance()
    const created = page.waitForResponse(response => response.url() === `${origin}${createPath}` && response.request().method() === 'POST')
    armed = true; await dialog.getByRole('button', { name: 'Create draft', exact: true }).click()
    const response = await created; check(response.status() === 200 || response.status() === 201, `Create endpoint returned HTTP ${response.status()}; not retrying`)
    const body = await response.json(); check(Object.keys(body).length === 1 && productId(body.id), 'Create did not return a unique native product id; not retrying')
    createdId = body.id
    try {
      await page.waitForURL(url => url.origin === origin && url.pathname === `/app/products/${createdId}`)
      await page.getByRole('heading', { name: title, exact: true }).waitFor()
      await confirmOwnedDraft()
      for (const site of ids) {
        const response = await fetch(`${origin}/store/products?${new URLSearchParams({ id: createdId, fields: 'id', limit: 2 })}`, { redirect: 'error', headers: { 'x-publishable-api-key': fixture[site].key }, signal: AbortSignal.timeout(10000) })
        check(response.status === 200, 'Unable to verify public draft visibility')
        const result = await response.json(); check(result.count === 0 && result.products?.length === 0, 'Draft is visible in a storefront')
      }
    } finally {
      await confirmOwnedDraft()
      check(beforeOrders === await orders(), 'Orders changed during the test; automated cleanup stopped')
      const deletion = await context.request.delete(`${origin}/admin/products/${createdId}`, { maxRedirects: 0, timeout: 12000 })
      check(deletion.status() === 200, `Cleanup returned HTTP ${deletion.status()}; not retrying`)
      const removed = await deletion.json(); check(removed.id === createdId && removed.deleted === true, 'Deletion did not acknowledge the exact test draft')
      await get(`/admin/products/${createdId}`, { fields: 'id' }, 404)
      check((await Promise.all([lookup(), lookup('craft'), lookup('north')])).every(rows => rows.length === 0), 'Unique marker still present after cleanup')
      check(beforeOrders === await orders(), 'Order snapshot changed after cleanup'); cleaned = true
    }
    console.log(JSON.stringify({ checkedAt: new Date().toISOString(), target: 'loopback lab', createdOnce: attempts === 1, nativeDetail: true, draftOnlyInCraft: true, absentFromNorth: true, hiddenFromBothStorefronts: true, unchangedOrders: true, deletedOnlyOwnDraft: cleaned, detailAfterCleanup: 404 }))
  } finally {
    if (attempts && !cleaned) console.error('Not confirmed clean; do not repeat creation. Inspect this unique local marker:', title)
    await browser.close()
  }
}

run().catch(error => { console.error(error.name, String(error.message).split('\n')[0].replace(/(?:prod|sc|user)_[a-z\d_-]+/gi, '[redacted]')); process.exitCode = 1 })
