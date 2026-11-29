import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const env = parseEnv(readFileSync(fileURLToPath(new URL('../../server/.env', import.meta.url)), 'utf8'))
const api = 'http://localhost:9000'
const origins = ['http://localhost:8000', 'http://localhost:8001']
const get = async (url) => { const r = await fetch(url, { redirect: 'manual' }); return { status: r.status, headers: r.headers, body: await r.text() } }
const key = (shop) => execFileSync('/usr/lib/postgresql/17/bin/psql', [env.DATABASE_URL, '-At', '-c', `SELECT token FROM api_key WHERE title='TEST Shop ${shop}' AND revoked_at IS NULL`], { encoding: 'utf8' }).trim()
export function tags(html, tag) {
 return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>`, 'g'))].map(m => Object.fromEntries([...m[0].matchAll(/([\w:-]+)="([^"]*)"/g)].map(a => [a[1], a[2]])))
}
for (const [i, origin] of origins.entries()) {
 const sitemap = await get(origin + '/sitemap.xml'); assert.equal(sitemap.status, 200)
 const urls = [...sitemap.body.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1])
 assert.ok(urls.length);assert.ok(urls.every(u=>u.startsWith(origin+'/')))
 assert.ok(urls.includes(origin+'/products/test-shared'))
 assert.equal(urls.includes(origin+'/products/test-shop-a-only'), i===0)
 assert.ok(urls.includes(origin+'/collections/test-seo-shared'))
 assert.equal(urls.includes(origin+'/collections/test-seo-shop-a'), i===0)
 const collection=await get(origin+'/collections/test-seo-shared');assert.equal(collection.status,200)
 assert.ok(tags(collection.body,'link').some(t=>t.rel==='canonical' && t.href===origin+'/collections/test-seo-shared'))
 assert.ok(tags(collection.body,'meta').some(t=>t.property==='og:title' && t.content==='TEST SEO Shared'))
 assert.ok(!tags(collection.body,'meta').some(t=>t.name==='robots' && /noindex/.test(t.content)))
 assert.equal((await get(origin+'/collections/test-seo-shop-a')).status,i===0?200:404)
 assert.ok(!sitemap.body.match(/test-import-|test-catalog-/))
 const robots = await get(origin+'/robots.txt');assert.equal(robots.status,200)
 assert.ok(robots.body.includes('Sitemap: '+origin+'/sitemap.xml'))
 for (const p of ['cart','checkout','account','order/']) assert.ok(robots.body.includes('Disallow: /'+p))
 for (const p of ['/products/test-missing','/collections/test-missing','/test-unknown','/us/products/test-missing','/us/collections/test-missing','/.well-known/test-missing','/us/order/order_x/confirmed','/order/order_x/confirmed','/us/order/order_x/transfer/test','/us/order/order_x/transfer/test/accept','/us/order/order_x/transfer/test/decline']) assert.equal((await get(origin+p)).status,404,p)
 for (const p of ['/cart','/checkout','/us/checkout','/account','/account/orders','/us/order/test-missing/confirmed','/us/order/test-missing/transfer/test/accept']) {
  const r=await get(origin+p); const meta=tags(r.body,'meta')
  assert.ok(meta.some(t=>t.name==='robots' && /noindex/.test(t.content) && /nofollow/.test(t.content)),p)
 }
 const handle=i===0?'test-shop-a-only':'test-shared'
 const product=await get(origin+'/products/'+handle);assert.equal(product.status,200)
 assert.ok(tags(product.body,'link').some(t=>t.rel==='canonical' && t.href===origin+'/products/'+handle))
 assert.ok(!tags(product.body,'meta').some(t=>t.name==='robots' && /noindex/.test(t.content)))
 const json=JSON.parse(product.body.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])
 assert.equal(json['@type'],'Product');assert.equal(json.url,origin+'/products/'+handle)
 const headers={'x-publishable-api-key':key(i===0?'A':'B')}
 const regions=await fetch(api+'/store/regions',{headers}).then(r=>r.json())
 const region=regions.regions.find(r=>r.countries.some(c=>c.iso_2==='us'));assert.ok(region)
 const data=await fetch(api+`/store/products?handle=${handle}&region_id=${region.id}&fields=*variants.calculated_price`,{headers}).then(r=>r.json())
 const expected=data.products[0].variants.filter(v=>v.calculated_price?.calculated_amount!=null).map(v=>({sku:v.sku,price:v.calculated_price.calculated_amount.toFixed(2),currency:v.calculated_price.currency_code.toUpperCase()}))
 assert.deepEqual(json.offers.map(o=>({sku:o.sku,price:o.price,currency:o.priceCurrency})),expected)
 assert.ok(json.offers.every(o=>!('availability' in o)))
 console.log(`Shop ${i===0?'A':'B'}: sitemap ${urls.length} absolute URLs; no drafts; robots/private noindex; 404s; canonical; Store API offers ${expected.map(p=>p.price+' '+p.currency).join(', ')} OK`)
}
const redirect=await get(origins[0]+'/products/test-old-handle')
assert.equal(redirect.status,301);assert.equal(new URL(redirect.headers.get('location'),origins[0]).href,origins[0]+'/products/test-shop-a-only')
assert.equal((await get(origins[1]+'/products/test-old-handle')).status,404)
assert.equal((await get(origins[1]+'/products/test-shop-a-only')).status,404)
const nested=await get(origins[0]+'/collections/test-seo-shop-a/products/test-shop-a-only')
assert.equal(nested.status,301);assert.equal(new URL(nested.headers.get('location'),origins[0]).href,origins[0]+'/products/test-shop-a-only')
console.log('Shop A-only redirect and collection/product canonical redirect: 301 OK; Shop B hidden product: 404 OK')
