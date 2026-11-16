import { shopCatalog } from '@lib/seo/catalog'
import { getSiteOrigin } from '@lib/util/site'
import type { MetadataRoute } from 'next'
export const dynamic = 'force-dynamic'
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = await getSiteOrigin()
  const { products, collections } = await shopCatalog()
  return [
    { url: origin + '/' },
    ...products.filter(p => p.handle).map(p => ({ url: `${origin}/products/${encodeURIComponent(p.handle!)}` })),
    ...collections.map(c => ({ url: `${origin}/collections/${encodeURIComponent(c.handle!)}` })),
  ]
}
