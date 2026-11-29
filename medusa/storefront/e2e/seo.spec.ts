import { test, expect } from '@playwright/test'
import { resolve } from 'node:path'
const a = process.env.SHOP_A_URL || 'http://localhost:8000'
const b = process.env.SHOP_B_URL || 'http://localhost:8001'
const evidence = resolve(__dirname, '../../docs/verification/task-05')

test('per-shop sitemap, product SEO and checkout noindex', async ({ page, context }) => {
  for (const [shop, origin] of [['a', a], ['b', b]]) {
    const response = await page.goto(origin + '/sitemap.xml')
    expect(response?.status()).toBe(200)
    const xml = await response!.text()
    expect(xml).toContain(origin + '/products/test-shared')
    expect(xml.includes('test-shop-a-only')).toBe(shop === 'a')
    expect(xml).toContain(origin + '/collections/test-seo-shared')
    expect(xml.includes('test-seo-shop-a')).toBe(shop === 'a')
    expect(xml).not.toMatch(/test-import-|test-catalog-/)
    await page.screenshot({ path: `${evidence}/sitemap-shop-${shop}.png`, fullPage: true })
  }
  const response = await page.goto(a + '/products/test-shop-a-only')
  expect(response?.status()).toBe(200)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', a + '/products/test-shop-a-only')
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', a + '/products/test-shop-a-only')
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'TEST Shop A Only')
  await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'website')
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary')
  expect(await page.locator('meta[name="robots"]').evaluateAll(nodes => nodes.map(n => n.getAttribute('content')).join(','))).not.toContain('noindex')
  expect(await page.locator('meta[property="og:image"]').count()).toBe(0)
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!)
  expect(data['@type']).toBe('Product')
  expect(data.offers.length).toBeGreaterThan(0)
  expect(data.offers.every((o: Record<string, unknown>)=>typeof o.price === 'string' && o.priceCurrency === 'USD' && !('availability' in o))).toBe(true)
  const summary = await page.evaluate(() => ({
    source: location.href,
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    metadata: Array.from(document.querySelectorAll('meta')).filter(m => /^(og:|twitter:|description|robots)/.test(m.getAttribute('property') || m.name)).map(m => ({name:m.getAttribute('property') || m.name, content:m.content})),
    jsonLd: JSON.parse(document.querySelector('script[type="application/ld+json"]')!.textContent!),
  }))
  const evidencePage = await context.newPage()
  await evidencePage.setContent('<h1>Task 05: values read from the actual product document</h1><pre style="white-space:pre-wrap;font:18px monospace"></pre>')
  await evidencePage.locator('pre').evaluate((el, text) => { el.textContent = text }, JSON.stringify(summary, null, 2))
  await evidencePage.screenshot({ path: `${evidence}/product-head-seo.png`, fullPage: true })
  await evidencePage.close()
  await page.getByTestId('option-button').filter({ hasText: /^TEST Large$/ }).click()
  await page.getByTestId('add-product-button').click()
  await expect(page.getByTestId('add-product-button')).toBeEnabled()
  await page.goto(a + '/us/checkout')
  await expect(page.getByTestId('checkout-container')).toBeVisible()
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
  await page.screenshot({ path: `${evidence}/checkout-noindex.png`, fullPage: true })
})
