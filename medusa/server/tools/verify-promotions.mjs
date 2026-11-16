import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

// Local TEST database only. Never log credentials or full API responses.
const env = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'))
const db = new URL(env.DATABASE_URL)
assert.equal(db.hostname, '127.0.0.1')
assert.equal(db.port, '55432')
const base = 'http://localhost:9000'
const key = shop => execFileSync('/usr/lib/postgresql/17/bin/psql', [env.DATABASE_URL, '-At', '-c',
  `SELECT token FROM api_key WHERE title='TEST Shop ${shop}' AND revoked_at IS NULL`], { encoding: 'utf8' }).trim()
async function request(key, path, body, status = 200) {
  const response = await fetch(`${base}/store${path}`, { method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-publishable-api-key': key },
    body: body ? JSON.stringify(body) : undefined })
  assert.equal(response.status, status, `${path}: HTTP ${response.status}`)
  return response.json()
}
for (const [shop, code, quantity, discount] of [
  ['A', 'TEST10', 1, 2.5], ['A', 'TEST5OFF50', 1, 0], ['A', 'TEST5OFF50', 2, 5],
  ['A', 'TESTSHOPA', 1, 2.5], ['B', 'TESTSHOPA', 1, 0], ['A', 'TESTBOGUS', 1, 0],
]) {
  const token = key(shop)
  const { regions } = await request(token, '/regions')
  const region = regions.find(r => r.name === 'TEST US')
  const handle = shop === 'A' ? 'test-shop-a-only' : 'test-shared'
  const { products } = await request(token, `/products?handle=${handle}&region_id=${region.id}&fields=*variants.calculated_price`)
  assert.equal(products.length, 1)
  const variant = products[0].variants.find(v => v.title === 'TEST Large')
  const price = variant.calculated_price.calculated_amount
  if (shop === 'A') assert.equal(price, 25)
  const { cart } = await request(token, '/carts', { region_id: region.id, items: [{ variant_id: variant.id, quantity }] })
  if (code === 'TESTBOGUS') {
    await request(token, `/carts/${cart.id}`, { promo_codes: [code] }, 400)
    console.log('A TESTBOGUS: HTTP 400 rejected')
    continue
  }
  const { cart: updated } = await request(token, `/carts/${cart.id}`, { promo_codes: [code] })
  assert.equal(updated.discount_total, discount)
  assert.equal(updated.total, price * quantity - discount)
  assert.equal(updated.promotions.some(p => p.code === code), discount > 0)
  console.log(`${shop} ${code}: items=${price * quantity}, discount=${updated.discount_total}, total=${updated.total}; HTTP 200 ${discount ? 'applied' : 'no effect'}`)
}
