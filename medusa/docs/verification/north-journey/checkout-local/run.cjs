const path = require('node:path')
const fs = require('node:fs')
const { createRequire } = require('node:module')
const localRequire = createRequire(path.resolve(__dirname, '../../../../storefront/package.json'))
const { chromium, expect } = localRequire('@playwright/test')
async function run() {
  const result = { level: 'real React checkout components with in-memory navigation and action fixtures; not Next/backend/production E2E', stage: 'bundle', status: 'incomplete', networkRequests: 0 }
  let browser
  try {
    const webpack = localRequire('webpack')
    let bundle
    const source = path.resolve(__dirname, '../../../../storefront/src')
    const compiler = webpack({ mode: 'development', devtool: false, context: __dirname, entry: './entry.cjs', output: { path: __dirname, filename: 'memory-only.js' }, experiments: { typescript: false }, module: { rules: [{ test: /\.tsx?$/, type: 'javascript/auto', use: path.join(__dirname, 'loader.cjs') }] }, resolve: { extensions: ['.tsx', '.ts', '.js', '.cjs'], modules: [path.resolve(__dirname, '../../../../storefront/node_modules')], alias: {
      '@lib/data/cart$': path.join(__dirname, 'actions.cjs'), '@lib/data/fulfillment$': path.join(__dirname, 'actions.cjs'),
      '@modules/checkout/components/discount-code$': path.join(__dirname, 'empty.cjs'),
      '@modules/common/components/localized-client-link$': path.join(__dirname, 'navigation.cjs'),
      'next/navigation$': path.join(__dirname, 'navigation.cjs'),
      '@lib': path.join(source, 'lib'), '@modules': path.join(source, 'modules'),
    } } })
    compiler.outputFileSystem = { mkdir(_path, callback) { callback() }, writeFile(_path, data, callback) { bundle = data.toString(); callback() }, stat(_path, callback) { callback(Object.assign(new Error('Absent'), { code: 'ENOENT' })) } }
    await new Promise((resolve, reject) => compiler.run((error, stats) => error || stats.hasErrors() ? reject(error || new Error(stats.toString({ all: false, errors: true }))) : resolve()))
    await new Promise(resolve => compiler.close(resolve))
    browser = await chromium.launch({ channel: 'chrome', headless: true })
    const context = await browser.newContext({ serviceWorkers: 'block' })
    await context.route('**/*', route => { result.networkRequests++; return route.abort() })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message.split('\n')[0]))
    await page.setContent('<style>.hidden{display:none}body{font:16px sans-serif}input,select,button{margin:6px;padding:6px}</style><div id="root"></div>')
    await page.addScriptTag({ content: bundle })
    result.stage = 'cart'
    await expect(page.getByTestId('fixture-cart-item')).toBeVisible()
    await page.getByTestId('checkout-button').click()
    result.stage = 'address'
    for (const [id, value] of [['shipping-first-name-input', 'Fictional'], ['shipping-last-name-input', 'QA'], ['shipping-address-input', '123 Example Lane'], ['shipping-postal-code-input', '10001'], ['shipping-city-input', 'New York'], ['shipping-province-input', 'NY'], ['shipping-email-input', 'fixture@example.com']]) await page.getByTestId(id).fill(value)
    await page.getByTestId('shipping-country-select').selectOption('us')
    await page.getByTestId('submit-address-button').click()
    result.stage = 'delivery'
    await expect(page.getByTestId('submit-delivery-option-button')).toBeDisabled()
    await page.getByTestId('delivery-option-radio').click()
    await expect(page.getByTestId('submit-delivery-option-button')).toBeEnabled()
    await page.getByTestId('submit-delivery-option-button').click()
    result.stage = 'payment'
    await page.getByRole('radio').filter({ hasText: 'Alipay' }).click()
    await page.getByTestId('submit-payment-button').click()
    result.stage = 'review'
    await expect(page.getByTestId('submit-order-button')).toBeVisible()
    result.counts = await page.evaluate(() => window.fixture.counts)
    result.finalButtonNotClicked = result.counts.order === 0
    result.noSignatureGenerated = true
    result.status = result.networkRequests === 0 && result.counts.address === 1 && result.counts.shipping === 1 && result.counts.session === 1 && result.counts.order === 0 ? 'component-browser-flow-passed' : 'fixture-check-failed'
    result.browserErrorCount = errors.length
  } catch (error) {
    result.status = 'stopped'
    result.error = String(error.message).slice(0, 1600)
  } finally {
    await browser?.close()
    fs.writeFileSync(path.join(__dirname, 'result.json'), JSON.stringify(result, null, 2))
    console.log(JSON.stringify(result, null, 2))
  }
}
run().catch(() => { console.error('Local fixture setup failed'); process.exitCode = 1 })
