export type Format = 'shopify' | 'catalog-v1'
export interface Issue { row: number; column: string; code: string; message: string }
export interface Variant {
  sku: string; barcode: string; title: string; optionValues: Record<string, string>
  prices: { amount: string; currencyRaw: string | null }[]; compareAt: string; cost: string
  qty: number | null; grams: number | null; weight: string | null; weightUnit: string
  inventoryPolicyRaw: string; fulfillmentServiceRaw: string; taxableRaw: string; requiresShippingRaw: string
  sourceRow: number; raw: Record<string, string>; unmapped: Record<string, string>
}
export interface Product {
  handle: string; title: string; description: string; seoTitle: string; seoDescription: string; vendor: string; productType: string; tags: string[]; sourceStatus: string
  options: { name: string; values: string[] }[]; variants: Variant[]
  images: { src: string; position: number; alt: string; variantPosition: number | null }[]
  unmapped: Record<string, string>; sourceRows: number[]
  rawRows: { row: number; cells: Record<string, string> }[]
}
export interface Parsed { products: Product[]; errors: Issue[]; warnings: Issue[]; rowCount: number; digest: string; format: Format }
