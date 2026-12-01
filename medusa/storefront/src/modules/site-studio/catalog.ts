export type Catalog = {
  currency: string
  available: boolean
  items: { id: string; title: string; href: string; image: string | null; amount: number | null; varies: boolean }[]
  categories: { name: string; href: string }[]
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function quote(variants: unknown, currency: string) {
  let low = Infinity, high = -Infinity
  for (const variant of Array.isArray(variants) ? variants : []) {
    const price = variant?.calculated_price
    const amount = price?.calculated_amount
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || typeof price.currency_code !== "string" || price.currency_code.toUpperCase() !== currency) continue
    low = Math.min(low, amount)
    high = Math.max(high, amount)
  }
  return { amount: low === Infinity ? null : low, varies: high > low }
}

const slug = /^[a-z0-9][a-z0-9_-]*$/
export function publicCatalog(payload: unknown, currency: string, acceptImage: (url: unknown) => url is string): Catalog {
  const catalog: Catalog = { currency, available: false, items: [], categories: [] }
  if (!record(payload) || !Array.isArray(payload.products)) return catalog
  catalog.available = true
  for (const product of payload.products) {
    if (!record(product) || typeof product.id !== "string" || !product.id || typeof product.title !== "string" || !product.title.trim() ||
        typeof product.handle !== "string" || !slug.test(product.handle)) continue
    const href = `/products/${product.handle}`
    if (catalog.items.some(item => item.href === href || item.id === product.id)) continue
    const images = [product.thumbnail, ...(Array.isArray(product.images) ? product.images.map(image => image?.url) : [])]
    catalog.items.push({ id: product.id, title: product.title, href, image: images.find(acceptImage) ?? null, ...quote(product.variants, currency) })
    for (const category of Array.isArray(product.categories) ? product.categories : []) {
      if (!record(category) || typeof category.name !== "string" || !category.name.trim() || typeof category.handle !== "string" ||
          category.handle.length > 490 || !category.handle.split("/").every(part => slug.test(part))) continue
      const categoryHref = `/categories/${category.handle}`
      if (catalog.categories.length < 8 && !catalog.categories.some(item => item.href === categoryHref)) catalog.categories.push({ name: category.name, href: categoryHref })
    }
  }
  return catalog
}
