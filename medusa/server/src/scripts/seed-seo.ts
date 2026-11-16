import { ExecArgs } from '@medusajs/framework/types'
import { Modules } from '@medusajs/framework/utils'
import { createCollectionsWorkflow, updateProductsWorkflow } from '@medusajs/medusa/core-flows'

// Explicit opt-in, isolated TEST database only. Never replace an existing assignment.
export default async function seedSeo({ container }: ExecArgs) {
  const db = new URL(process.env.DATABASE_URL || '')
  if (!['localhost', '127.0.0.1'].includes(db.hostname) || db.port !== '55432' || db.pathname !== '/myfy') {
    throw new Error('SEO fixture seed requires the isolated local myfy database on 55432')
  }
  const service = container.resolve(Modules.PRODUCT)
  for (const [handle, collectionHandle, title] of [
    ['test-shop-a-only', 'test-seo-shop-a', 'TEST SEO Shop A'],
    ['test-shared', 'test-seo-shared', 'TEST SEO Shared'],
  ]) {
    const [product] = await service.listProducts({ handle })
    if (!product || product.status !== 'published' || !product.title.startsWith('TEST ')) throw new Error('Expected published TEST fixture')
    let [collection] = await service.listProductCollections({ handle: collectionHandle })
    if (product.collection_id && product.collection_id !== collection?.id) throw new Error('Existing collection assignment preserved; fixture setup stopped')
    if (!collection) {
      const { result } = await createCollectionsWorkflow(container).run({ input: { collections: [{ title, handle: collectionHandle }] } })
      collection = result[0]
    }
    if (!product.collection_id) await updateProductsWorkflow(container).run({ input: { products: [{ id: product.id, collection_id: collection.id }] } })
    console.log(`${collectionHandle}: TEST collection linked (idempotent)`)
  }
}
