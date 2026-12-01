export const signatureHandle = "danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room"

type CatalogEntry = { id: string; handle?: string | null }
type PricedVariant = { calculated_price?: { calculated_amount?: number | null; currency_code?: string | null } | null }

export function startingAmount(variants: PricedVariant[] | null | undefined, currency: string) {
  let minimum: number | null = null
  for (const variant of variants ?? []) {
    const price = variant.calculated_price
    const amount = price?.calculated_amount
    if (price?.currency_code?.toLowerCase() !== currency.toLowerCase()) continue
    if (typeof amount === "number" && Number.isFinite(amount) && amount >= 0) {
      minimum = minimum === null ? amount : Math.min(minimum, amount)
    }
  }
  return minimum
}

export function northEdit<Product extends CatalogEntry>(products: Product[]) {
  const signature = products.find(product => product.handle === signatureHandle) ?? null
  const others = products.filter(product => product.id && product.handle && product.handle !== signatureHandle)
  const highlights = ["torvella-", "orra-", "stonea-"].map(prefix => others.find(product => product.handle?.startsWith(prefix)))
  const collection: Product[] = []
  for (const product of [...highlights, ...others]) {
    if (product && !collection.some(entry => entry.id === product.id || entry.handle === product.handle)) collection.push(product)
    if (collection.length === 4) break
  }
  return { signature, collection }
}
