import { allPages } from '../src/lib/seo/pagination.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productCopy, buildProductStructuredData, toJsonLd } from '../src/lib/seo/product.ts'
import { matchRedirect } from '../src/lib/seo/redirects.ts'
import redirects from '../src/lib/seo/redirects.json' with { type: 'json' }

test('metadata overrides, plain description, truncation and fallback', () => {
 assert.deepEqual(productCopy({title:'TEST',description:'<p>Hello &amp; world</p>'}),{title:'TEST',description:'Hello & world'})
 assert.equal(productCopy({title:'TEST',description:'x'.repeat(200)}).description.length,160)
 assert.equal(productCopy({title:'TEST',metadata:{seo_title:'SEO',seo_description:'Override'}}).title,'SEO')
 assert.equal(productCopy({title:'TEST',metadata:{seo_description:'Override'}}).description,'Override')
 assert.match(productCopy({title:'TEST',description:'<script>bad</script>'}).description,/MyFY shop/)
})
test('real major-unit offers, currency, SKU; omit unsupported facts and missing prices',()=>{
 const product={title:'TEST',variants:[{sku:'TEST-1',calculated_price:{calculated_amount:25,currency_code:'usd'}}]}
 const data=buildProductStructuredData({product,productUrl:'http://localhost:8000/products/test'})
 assert.equal(data['@type'],'Product');assert.equal(data.sku,'TEST-1')
 assert.equal(data.offers[0].price,'25.00');assert.equal(data.offers[0].priceCurrency,'USD')
 assert.equal('availability' in data.offers[0],false);assert.equal('image' in data,false)
 product.variants[0].calculated_price={calculated_amount:0,currency_code:'eur'}
 assert.equal(buildProductStructuredData({product}).offers[0].price,'0.00')
 for(const calculated_price of [undefined,{calculated_amount:25},{currency_code:'usd'}]) {
  assert.equal('offers' in buildProductStructuredData({product:{title:'TEST',variants:[{calculated_price}]}}),false)
 }
})
test('script closing text round trips safely',()=>{
 const data={name:'</script><script>alert(1)</script>'};const json=toJsonLd(data)
 assert.ok(!json.includes('</script>'));assert.deepEqual(JSON.parse(json),data)
})
test('redirects match only the configured shop and exact path',()=>{
 assert.equal(matchRedirect(redirects,'http://localhost:8000','/products/test-old-handle'),'/products/test-shop-a-only')
 assert.equal(matchRedirect(redirects,'http://localhost:8001','/products/test-old-handle'),undefined)
 assert.equal(matchRedirect(redirects,'http://localhost:8000','/products/test-old-handle-other'),undefined)
 assert.equal(matchRedirect({'x':{'/a':'//evil'}},'x','/a'),undefined)
})

test('pagination traverses more than 100 products and server-clamped pages; rejects truncation', async()=>{
 const items=Array.from({length:237},(_,i)=>i), offsets=[]
 const result=await allPages(async offset=>{offsets.push(offset);return {items:items.slice(offset,offset+37),count:items.length}})
 assert.deepEqual(result,items);assert.deepEqual(offsets,[0,37,74,111,148,185,222])
 await assert.rejects(allPages(async()=>({items:[],count:1})),/Incomplete/)
})
