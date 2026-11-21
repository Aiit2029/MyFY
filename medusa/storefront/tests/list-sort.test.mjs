import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sortProducts } from '../src/lib/util/sort-products.ts'
import { imageAlt } from '../src/lib/util/image-alt.ts'

test('listing sorts title, latest and calculated prices without changing relevance order', () => {
  const products = [
    {id:'a',title:'TEST Zebra',created_at:'2026-01-01',variants:[{calculated_price:{calculated_amount:9}}]},
    {id:'b',title:'TEST Apple',created_at:'2026-02-01',variants:[{calculated_price:{calculated_amount:2}}]},
  ]
  for (const sort of ['title','created_at','price_asc']) assert.deepEqual(sortProducts(products,sort).map(p=>p.id),['b','a'])
  for (const sort of ['relevance','price_desc']) assert.deepEqual(sortProducts(products,sort).map(p=>p.id),['a','b'])
  assert.deepEqual(products.map(p=>p.id),['a','b'])
})
test('gallery alt uses numbered fallback while retaining metadata alt', () => {
  const product={title:'TEST',images:[{url:'https://example.com/test.png',metadata:{alt:'TEST detail'}}]}
  assert.equal(imageAlt(product, product.images[0].url, 'TEST – image 1'),'TEST detail')
  assert.equal(imageAlt(product, 'https://example.com/other.png', 'TEST – image 2'),'TEST – image 2')
})
