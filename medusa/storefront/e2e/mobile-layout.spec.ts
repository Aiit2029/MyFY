import { test, expect } from "@playwright/test"

// TEST DB only; deliberately no screenshots or writes.
test('TEST storefront fits 390px and store/search use Store API', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of ['/us', '/us/store', '/us/products/test-shared', '/us/cart']) {
    await page.goto(path)
    await expect(page.locator('header')).toBeVisible()
    const width = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
    expect(width.scroll, path).toBeLessThanOrEqual(width.client)
  }
  await page.goto('/us/store?sortBy=title')
  await expect(page.getByTestId('products-list')).toBeVisible()
  await expect(page.getByTestId('product-wrapper').first()).toBeVisible()
  await page.goto('/us/search?q=TEST')
  await expect(page.getByTestId('search-results')).toBeVisible()
  await expect(page.getByTestId('product-wrapper').first()).toBeVisible()
})
