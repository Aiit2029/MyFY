import type { HttpTypes } from '@medusajs/types'

export function plainText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim() : ''
}
export function productCopy(product: Pick<HttpTypes.StoreProduct, 'title' | 'description' | 'metadata'>) {
  return {
    title: plainText(product.metadata?.seo_title) || product.title || 'MyFY Store',
    description: plainText(product.metadata?.seo_description) || plainText(product.description).slice(0, 160) || 'Explore products from this MyFY shop.',
  }
}
export function productImages(product: HttpTypes.StoreProduct) {
  return Array.from(new Set([...(product.images ?? []).map(i => i.url), product.thumbnail].filter((s): s is string => !!s)))
}
export const getPricedVariants = (product: HttpTypes.StoreProduct) =>
  (product.variants ?? []).filter(v => typeof v.calculated_price?.calculated_amount === 'number' && Number.isFinite(v.calculated_price.calculated_amount) && !!v.calculated_price.currency_code)

export function buildProductStructuredData({ product, productUrl }: { product: HttpTypes.StoreProduct; productUrl: string }) {
  const offers = getPricedVariants(product).map(v => ({
    '@type': 'Offer', url: productUrl, sku: v.sku || undefined,
    price: v.calculated_price!.calculated_amount!.toFixed(2),
    priceCurrency: v.calculated_price!.currency_code!.toUpperCase(),
  }))
  const images = productImages(product)
  return {
    '@context': 'https://schema.org', '@type': 'Product', name: product.title,
    description: plainText(product.description) || productCopy(product).description,
    url: productUrl, sku: product.variants?.length === 1 ? product.variants[0].sku || undefined : undefined,
    ...(images.length ? { image: images } : {}),
    ...(offers.length ? { offers } : {}),
  }
}
export const toJsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c')
