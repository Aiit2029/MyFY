import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { execFileSync } from 'node:child_process'

const env = parseEnv(readFileSync(resolve(__dirname, '../../server/.env'), 'utf8'))
const shopA = process.env.SHOP_A_URL || 'http://localhost:8000'
const shopB = process.env.SHOP_B_URL || 'http://localhost:8001'
const admin = process.env.ADMIN_URL || 'http://localhost:9000'
const evidence = resolve(__dirname, '../../docs/verification/task-03')

test('published channel isolation, guest manual checkout, admin capture', async ({ browser }) => {
  const a = await browser.newContext()
  const b = await browser.newContext()
  const staff = await browser.newContext()
  const page = await a.newPage()
  const other = await b.newPage()
  let orderId = ''
  const guestEmail = `test-buyer-${Date.now()}@example.com`
  try {
    await test.step('Published A-visible / B-hidden and no drafts', async () => {
      await page.goto(`${shopA}/us`)
      await expect(page.getByTestId('product-title')).toHaveText(['TEST Shop A Only', 'TEST Shared Product'])
      await page.screenshot({ path: `${evidence}/shop-a-catalog.png`, fullPage: true })
      await other.goto(`${shopB}/us`)
      await expect(other.getByTestId('product-title')).toHaveText(['TEST Shared Product'])
      await expect(other.locator('a[href*="test-shop-a-only"]')).toHaveCount(0)
      for (const p of [page, other]) {
        await expect(p.locator('a[href*="test-import-"],a[href*="test-catalog-"]')).toHaveCount(0)
      }
      await other.screenshot({ path: `${evidence}/shop-b-catalog.png`, fullPage: true })
      await other.goto(`${shopB}/us/products/test-shop-a-only`)
      await expect(other.getByText(/page.*not found/i)).toBeVisible()
      await expect(other.getByText('TEST Shop A Only', { exact: true })).toHaveCount(0)
      await other.screenshot({ path: `${evidence}/shop-b-hidden-product.png`, fullPage: true })
    })
    await test.step('Guest checkout with $5.00 shipping and TEST manual payment', async () => {
      await page.goto(`${shopA}/us/products/test-shop-a-only`)
      await page.getByTestId('option-button').filter({ hasText: /^TEST Large$/ }).click()
      await page.getByTestId('add-product-button').click()
      await expect(page.getByTestId('add-product-button')).toBeEnabled()
      await page.goto(`${shopA}/us/cart`)
      await expect(page.getByText('TEST Shop A Only', { exact: true }).first()).toBeVisible()
      await page.screenshot({ path: `${evidence}/shop-a-cart.png`, fullPage: true })
      // Ports share browser cookies: prove the same browser still has no A cart in B.
      const sameBrowserB = await a.newPage()
      await sameBrowserB.goto(`${shopB}/us/cart`)
      await expect(sameBrowserB.getByText('TEST Shop A Only', { exact: true })).toHaveCount(0)
      await expect(sameBrowserB.getByTestId('empty-cart-message')).toBeVisible()
      await sameBrowserB.close()
      await page.getByRole('link', { name: /go to checkout/i }).click()
      const values: Record<string,string> = {
        'shipping-first-name-input': 'TEST', 'shipping-last-name-input': 'Buyer',
        'shipping-address-input': '123 Test Street', 'shipping-postal-code-input': '10001',
        'shipping-city-input': 'New York', 'shipping-province-input': 'NY',
        'shipping-email-input': guestEmail, 'shipping-phone-input': '2025550100',
      }
      for (const [id, value] of Object.entries(values)) await page.getByTestId(id).fill(value)
      await page.getByTestId('shipping-country-select').selectOption('us')
      await page.getByTestId('submit-address-button').click()
      const shipping = page.getByTestId('delivery-option-radio').filter({ hasText: 'TEST US flat rate' })
      await expect(shipping).toContainText('$5.00')
      await shipping.click()
      await page.getByTestId('submit-delivery-option-button').click()
      await page.getByRole('radio', { name: /TEST \/ Manual Payment/i }).click()
      await page.getByTestId('submit-payment-button').click()
      await expect(page.getByTestId('submit-order-button')).toBeEnabled()
      await expect(page.getByTestId('payment-method-summary')).toContainText('TEST / Manual Payment')
      await expect(page.getByText(/TEST US flat rate/).first()).toBeVisible()
      await page.screenshot({ path: `${evidence}/shop-a-checkout.png`, fullPage: true })
      await page.getByTestId('submit-order-button').click()
      await page.waitForURL(/\/order\/order_.*\/confirmed/)
      orderId = page.url().match(/\/order\/(order_[^/]+)\//)![1]
      await expect(page.getByText(/order number/i)).toBeVisible()
      await expect(page.getByTestId('payment-amount')).toContainText('authorized')
      await expect(page.getByText(/we have sent/i)).toHaveCount(0)
      await page.screenshot({ path: `${evidence}/shop-a-order-success.png`, fullPage: true })
      // Existing confirmation access now needs both opaque order ID and exact email.
      const key = execFileSync('/usr/lib/postgresql/17/bin/psql', [env.DATABASE_URL!, '-At', '-c',
        "SELECT token FROM api_key WHERE title='TEST Shop A' AND revoked_at IS NULL"], { encoding: 'utf8' }).trim()
      for (const [id, email, status] of [
        [orderId, guestEmail, 200], [orderId, 'wrong@example.com', 404],
        ['order_TEST_missing', guestEmail, 404], [orderId, '', 404],
      ] as const) {
        const response = await fetch(`${admin}/store/orders/${id}`, {
          headers: { 'x-publishable-api-key': key, 'x-order-email': email },
        })
        expect(response.status).toBe(status)
        if (status === 404) expect(await response.json()).toEqual({ message: 'Order not found' })
      }
      console.log(`Created synthetic order: ${orderId}; shipping $5.00; provider pp_system_default`)
    })
    await test.step('Existing Medusa admin captures the same order', async () => {
      if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) throw new Error('Configure local ADMIN_EMAIL / ADMIN_PASSWORD')
      const dashboard = await staff.newPage()
      await dashboard.goto(`${admin}/app`)
      await dashboard.locator('input[name="email"]').fill(env.ADMIN_EMAIL)
      await dashboard.locator('input[name="password"]').fill(env.ADMIN_PASSWORD)
      await dashboard.getByRole('button', { name: /continue|log in|sign in/i }).click()
      await dashboard.waitForURL(url => !url.pathname.includes('login'))
      await dashboard.goto(`${admin}/app/orders/${orderId}`)
      await dashboard.getByRole('button', { name: /capture/i }).click()
      await dashboard.getByRole('button', { name: 'Confirm', exact: true }).click()
      await expect(dashboard.getByText('Captured', { exact: true }).first()).toBeVisible()
      await dashboard.screenshot({ path: `${evidence}/admin-order-captured.png`, fullPage: true })
      console.log(`Admin capture confirmed in real UI for ${orderId}`)
    })
  } finally {
    await a.close(); await b.close(); await staff.close()
  }
})
