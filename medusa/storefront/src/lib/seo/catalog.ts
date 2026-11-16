import { allPages } from "./pagination"
import 'server-only'
import { sdk } from '@lib/config'
import type { HttpTypes } from '@medusajs/types'

// Store collections are global. Only collections attached to this key's published
// products belong in this shop's catalog. No total cap; fail on incomplete pages.
export async function shopCatalog() {
  const products = (await allPages<HttpTypes.StoreProduct>(async offset => {
    const page = await sdk.store.product.list({ limit: 100, offset, fields: 'id,handle,status,updated_at,*collection' })
    return { items: page.products, count: page.count }
  })).filter(p => !p.status || p.status === 'published')
  const collections = Array.from(new Map(products.flatMap(p => p.collection?.handle ? [[p.collection.id, p.collection] as const] : [])).values())
  return { products, collections }
}
