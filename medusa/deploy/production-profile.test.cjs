const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { execFileSync } = require('node:child_process')
const { test } = require('node:test')

const base = resolve(__dirname, '..')
const profile = JSON.parse(execFileSync('docker', ['compose', '--project-name', 'profile-check', '--env-file', resolve(__dirname, 'env.prod.example'), '-f', resolve(base, 'docker-compose.prod.yml'), 'config', '--format', 'json'], {
  env: { ...process.env, API_DOMAIN: 'api.forlz.com', SHOP_A_DOMAIN: 'north.forlz.com', SHOP_B_DOMAIN: 'craft.forlz.com', ALIPAY_PROD_ENABLED: 'true', TEAM_ACCESS_ENABLED: 'true' },
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
})).services

test('only North serves the two existing apex aliases, with exact storefront and auth origins', () => {
  const caddy = readFileSync(resolve(__dirname, 'Caddyfile'), 'utf8')
  assert.match(caddy, /\{\$SHOP_A_DOMAIN\}, forlz\.com, www\.forlz\.com\s*\{[^}]*reverse_proxy storefront-shop-a:8000/)
  assert.match(caddy, /\{\$SHOP_B_DOMAIN\}\s*\{[^}]*reverse_proxy storefront-shop-b:8001/)
  const origins = ['https://north.forlz.com', 'https://craft.forlz.com', 'https://forlz.com', 'https://www.forlz.com']
  const api = profile['medusa-server'].environment
  assert.deepEqual(new Set(api.STORE_CORS.split(',')), new Set(origins))
  assert.deepEqual(new Set(api.AUTH_CORS.split(',')), new Set(['https://api.forlz.com', ...origins]))
  assert.equal(api.ADMIN_CORS, 'https://api.forlz.com')
})

test('this deployment cannot enable staff or Alipay via existing host env values', () => {
  const api = profile['medusa-server'].environment
  assert.equal(api.TEAM_ACCESS_ENABLED, 'false')
  assert.equal(api.ALIPAY_ENABLED, 'false')
  for (const key of ['TEAM_OWNER_IDS', 'ALIPAY_APP_ID', 'ALIPAY_PUBLIC_KEY', 'ALIPAY_PRIVATE_KEY', 'ALIPAY_SELLER_ID']) assert.ok(!api[key])
  for (const service of ['medusa-server', 'storefront-shop-a', 'storefront-shop-b']) assert.equal(profile[service].environment.MYFY_CHECKOUT_PAUSED, 'true')
  for (const service of ['storefront-shop-a', 'storefront-shop-b']) assert.equal(profile[service].build.args.MYFY_CHECKOUT_PAUSED, 'true')
  assert.match(readFileSync(resolve(base, 'server/.dockerignore'), 'utf8'), /^src\/admin\/routes\/team-access\/?$/m)
})
