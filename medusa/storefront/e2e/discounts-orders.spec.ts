import { test, expect, Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'

const env = parseEnv(readFileSync(resolve(__dirname, '../../server/.env'), 'utf8'))
const shopA = 'http://localhost:8000'
const shopB = 'http://localhost:8001'
const admin = 'http://localhost:9000'
const evidence = resolve(__dirname, '../../docs/verification/task-04')
const run = `${Date.now()}-${randomBytes(3).toString('hex')}`
const emailA = `test-customer-a-${run}@example.com`
const emailB = `test-customer-b-${run}@example.com`
const key = execFileSync('/usr/lib/postgresql/17/bin/psql', [env.DATABASE_URL!, '-At', '-c',
  "SELECT token FROM api_key WHERE title='TEST Shop A' AND revoked_at IS NULL"], { encoding: 'utf8' }).trim()

async function api(path: string, body?: object, token?: string, status = 200, extraHeaders: Record<string, string> = {}) {
  const res = await fetch(`${admin}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-publishable-api-key': key,
      ...(token ? { authorization: `Bearer ${token}` } : {}), ...extraHeaders },
    body: body ? JSON.stringify(body) : undefined,
  })
  expect(res.status, `${path} status`).toBe(status)
  return res.json()
}
async function customer(email: string) {
  const password = randomBytes(24).toString('base64url')
  const { token } = await api('/auth/customer/emailpass/register', { email, password })
  await api('/store/customers', { email, first_name: 'TEST', last_name: 'Customer' }, token)
  const { token: loginToken } = await api('/auth/customer/emailpass', { email, password })
  return { password, token: loginToken }
}
async function login(page: Page, email: string, password: string) {
  await page.goto(`${shopA}/us/account`)
  await page.getByTestId('email-input').fill(email)
  await page.getByTestId('password-input').fill(password)
  await page.getByTestId('sign-in-button').click()
  await expect(page.getByTestId('login-page')).toHaveCount(0)
}
async function addProduct(page: Page, shop: string, handle: string) {
  await page.goto(`${shop}/us/products/${handle}`)
  await page.getByTestId('option-button').filter({ hasText: /^TEST Large$/ }).click()
  await page.getByTestId('add-product-button').click()
  await expect(page.getByTestId('add-product-button')).toBeEnabled()
  await page.goto(`${shop}/us/cart`)
  await expect(page.getByTestId('cart-total')).toHaveAttribute('data-value', '25')
}
async function promo(page: Page, code: string) {
  if (!await page.getByTestId('discount-input').isVisible()) await page.getByTestId('add-discount-button').click()
  await page.getByTestId('discount-input').fill(code)
  await page.getByTestId('discount-apply-button').click()
}
async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true })
}

test('native promotions, admin search and customer order ownership', async ({ browser }) => {
  const ca = await customer(emailA)
  const cb = await customer(emailB)
  const a = await browser.newContext()
  const b = await browser.newContext()
  const staff = await browser.newContext()
  const page = await a.newPage()
  const other = await b.newPage()
  try {
    await login(page, emailA, ca.password)
    await addProduct(page, shopA, 'test-shop-a-only')
    await promo(page, 'TESTBOGUS')
    await expect(page.getByTestId('discount-error-message')).not.toBeEmpty()
    await expect(page.getByTestId('cart-total')).toHaveAttribute('data-value', '25')
    await shot(page, 'discount-invalid')
    await promo(page, 'TEST5OFF50')
    await expect(page.getByTestId('discount-error-message')).toContainText('not eligible')
    await expect(page.getByTestId('cart-total')).toHaveAttribute('data-value', '25')
    await shot(page, 'discount-ineligible')
    await promo(page, 'TEST10')
    await expect(page.getByTestId('cart-discount')).toHaveAttribute('data-value', '2.5')
    await expect(page.getByTestId('cart-total')).toHaveAttribute('data-value', '22.5')
    await shot(page, 'discount-applied')
    await addProduct(other, shopB, 'test-shared')
    await promo(other, 'TESTSHOPA')
    await expect(other.getByTestId('discount-error-message')).toContainText('not eligible')
    await expect(other.getByTestId('cart-total')).toHaveAttribute('data-value', '25')
    await shot(other, 'discount-shopb-rejected')
    await page.getByRole('link', { name: /go to checkout/i }).click()
    await page.getByTestId('remove-discount-button').click()
    await expect(page.getByTestId('cart-discount')).toHaveCount(0)
    await promo(page, 'TEST10')
    await expect(page.getByTestId('cart-discount')).toHaveAttribute('data-value', '2.5')
    const values: Record<string,string> = {
      'shipping-first-name-input': 'TEST', 'shipping-last-name-input': 'Customer A',
      'shipping-address-input': '123 Test Street', 'shipping-postal-code-input': '10001',
      'shipping-city-input': 'New York', 'shipping-province-input': 'NY',
      'shipping-email-input': emailA, 'shipping-phone-input': '2025550100',
    }
    for (const [id, value] of Object.entries(values)) await page.getByTestId(id).fill(value)
    await page.getByTestId('shipping-country-select').selectOption('us')
    await page.getByTestId('submit-address-button').click()
    await page.getByTestId('delivery-option-radio').filter({ hasText: 'TEST US flat rate' }).click()
    await page.getByTestId('submit-delivery-option-button').click()
    await page.getByRole('radio', { name: /TEST \/ Manual Payment/i }).click()
    await page.getByTestId('submit-payment-button').click()
    await expect(page.getByTestId('cart-total')).toHaveAttribute('data-value', '27.5')
    await page.getByTestId('submit-order-button').click()
    await page.waitForURL(/\/order\/order_.*\/confirmed/)
    const orderId = page.url().match(/\/order\/(order_[^/]+)\//)![1]
    const { order } = await api(`/store/orders/${orderId}`, undefined, ca.token)
    expect(order.discount_total).toBe(2.5)
    expect(order.total).toBe(27.5)
    await api(`/store/orders/${orderId}`, undefined, cb.token, 404)
    await api(`/store/orders/${orderId}`, undefined, undefined, 404)
    await api(`/store/orders/${orderId}`, undefined, undefined, 404, { 'x-order-email': emailA })
    await api(`/store/orders/${orderId}`, undefined, cb.token, 404, { 'x-order-email': emailA })
    await api('/store/orders/order_TEST_missing', undefined, cb.token, 404)
    const { orders: bOrders } = await api('/store/orders', undefined, cb.token)
    expect(bOrders).toHaveLength(0)
    await page.goto(`${shopA}/us/account/orders`)
    await expect(page.getByTestId('order-display-id')).toHaveText(String(order.display_id))
    await expect(page.getByTestId('order-amount')).toHaveText('$27.50')
    await shot(page, 'customer-a-orders')
    await page.getByTestId('order-details-link').click()
    await expect(page.getByTestId('order-email')).toHaveText(emailA)
    await shot(page, 'customer-a-order-detail')
    const detailUrl = page.url()
    await login(other, emailB, cb.password)
    await other.goto(`${shopA}/us/account/orders`)
    await expect(other.getByTestId('order-card')).toHaveCount(0)
    await shot(other, 'customer-b-orders')
    await other.goto(detailUrl)
    await expect(other.getByText(/page.*not found/i)).toBeVisible()
    await expect(other.getByText(emailA, { exact: true })).toHaveCount(0)
    await expect(other.getByText('123 Test Street')).toHaveCount(0)
    await shot(other, 'customer-b-forbidden')
    const dashboard = await staff.newPage()
    await dashboard.goto(`${admin}/app`)
    await dashboard.locator('input[name="email"]').fill(env.ADMIN_EMAIL!)
    await dashboard.locator('input[name="password"]').fill(env.ADMIN_PASSWORD!)
    await dashboard.getByRole('button', { name: /continue|log in|sign in/i }).click()
    await dashboard.waitForURL(url => !url.pathname.includes('login'))
    await dashboard.goto(`${admin}/app/orders/${orderId}`)
    await dashboard.getByText('Discount Total', { exact: true }).click()
    await expect(dashboard.getByText('(TEST10)', { exact: true })).toBeVisible()
    await expect(dashboard.getByText(/27\.50/).first()).toBeVisible()
    await expect(dashboard.getByText(/2\.50/).first()).toBeVisible()
    await shot(dashboard, 'admin-order-discount')
    await dashboard.goto(`${admin}/app/orders`)
    const search = dashboard.getByPlaceholder('Search', { exact: true })
    const orderRow = dashboard.getByRole('row').filter({ has: dashboard.getByRole('cell', { name: `#${order.display_id}`, exact: true }) })
    for (const [query, name] of [[String(order.display_id), 'admin-search-number'], [emailA, 'admin-search-email']]) {
      const response = dashboard.waitForResponse(r => {
        const url = new URL(r.url())
        return url.pathname === '/admin/orders' && url.searchParams.get('q') === query && r.status() === 200
      })
      await search.fill(query)
      const result = await (await response).json()
      expect(result.orders.map((o: { id: string }) => o.id)).toContain(orderId)
      if (query === emailA) expect(result.count).toBe(1)
      await expect(dashboard.getByRole('row')).toHaveCount(result.orders.length + 1)
      await expect(orderRow).toHaveCount(1)
      await shot(dashboard, name)
    }
    await search.fill('')
    await expect(dashboard).toHaveURL(url => !url.searchParams.has('q'))
    for (const channel of ['TEST Shop A', 'TEST Shop B']) {
      if (channel === 'TEST Shop B') await dashboard.getByText('Clear all', { exact: true }).click()
      await dashboard.getByRole('button', { name: 'Add filter' }).click()
      await dashboard.getByText('Sales Channel', { exact: true }).last().click()
      const response = dashboard.waitForResponse(r => {
        const url = new URL(r.url())
        return url.pathname === '/admin/orders' && Array.from(url.searchParams.keys()).some(k => k.includes('sales_channel')) && !url.searchParams.has('q') && r.status() === 200
      })
      await dashboard.getByText(channel, { exact: true }).last().click()
      const result = await (await response).json()
      expect(result.orders.every((o: { sales_channel: { name: string } }) => o.sales_channel.name === channel)).toBe(true)
      await dashboard.keyboard.press('Escape')
      await expect(dashboard).toHaveURL(/sales_channel/)
      await expect(orderRow).toHaveCount(channel === 'TEST Shop A' ? 1 : 0)
      if (channel === 'TEST Shop A') {
        await expect(dashboard.getByRole('row')).toHaveCount(result.orders.length + 1)
        await shot(dashboard, 'admin-filter-channel')
      }
    }
    console.log(`TEST order #${order.display_id}: items 25, discount 2.5, shipping 5, total 27.5; A owns, B/anonymous denied`)
  } finally {
    await a.close(); await b.close(); await staff.close()
  }
})
