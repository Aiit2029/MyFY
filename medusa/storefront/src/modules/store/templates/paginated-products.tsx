import { listProductsWithSort } from "@lib/data/products"
import { getRegion } from "@lib/data/regions"
import { getShopLanguage } from "@lib/market/server"
import { label } from "@lib/market/labels"
import { northCatalogPrice } from "@lib/util/north-catalog-price"
import { OptionValueIds } from "@lib/util/product-option-filters"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import ProductPreview from "@modules/products/components/product-preview"
import { Pagination } from "@modules/store/components/pagination"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"
import styles from "./north-catalog.module.css"

const PRODUCT_LIMIT = 12

type PaginatedProductsParams = {
  limit: number
  collection_id?: string[]
  category_id?: string[]
  id?: string[]
  order?: string
}

function matchesCategory(title: string, handle: string, category?: string, northCatalog = false): boolean {
  if (!category || category === "all") return true
  const hay = `${title} ${handle}`.toLowerCase()
  if (northCatalog && category === "table") return /\b(?:table(?:top)?s?|sculptures?)\b/.test(hay)
  if (category === "pendant") return hay.includes("pendant")
  if (category === "ceiling") return hay.includes("ceiling") || hay.includes("flush")
  if (category === "wall") return hay.includes("wall") || hay.includes("sconce")
  if (category === "table") return hay.includes("table") || hay.includes("sculpture")
  return true
}

function matchesPriceBand(amount: number | null | undefined, priceBand?: string): boolean {
  if (!priceBand || priceBand === "all") return true
  if (typeof amount !== "number") return false
  if (priceBand === "under100") return amount < 100
  if (priceBand === "100to180") return amount >= 100 && amount <= 180
  if (priceBand === "over180") return amount > 180
  return true
}

export default async function PaginatedProducts({
  sortBy,
  page,
  collectionId,
  categoryId,
  productsIds,
  countryCode,
  optionValueIds,
  category,
  priceBand,
  northCatalog = false,
}: {
  sortBy?: SortOptions
  page: number
  collectionId?: string
  categoryId?: string
  productsIds?: string[]
  countryCode: string
  optionValueIds?: OptionValueIds
  category?: string
  priceBand?: string
  northCatalog?: boolean
}) {
  const hasClientFacets =
    (category && category !== "all") || (priceBand && priceBand !== "all")
  const language = await getShopLanguage(countryCode)
  const text = (value: string) => label(language,value)

  const queryParams: PaginatedProductsParams = {
    limit: hasClientFacets ? 50 : PRODUCT_LIMIT,
  }

  if (collectionId) {
    queryParams["collection_id"] = [collectionId]
  }
  if (categoryId) {
    queryParams["category_id"] = [categoryId]
  }
  if (productsIds) {
    queryParams["id"] = productsIds
  }
  if (sortBy === "created_at") {
    queryParams["order"] = "-created_at"
  }

  const region = await getRegion(countryCode)
  if (!region) {
    return null
  }

  const {
    response: { products: rawProducts, count },
  } = await listProductsWithSort({
    page: hasClientFacets ? 1 : page,
    queryParams,
    sortBy,
    countryCode,
    optionValueIds,
  })

  const filtered = hasClientFacets
    ? rawProducts.filter((p) => {
        if (!matchesCategory(p.title ?? "", p.handle ?? "", category, northCatalog)) return false
        const { cheapestPrice } = northCatalogPrice(p.variants, region.currency_code)
        return matchesPriceBand(cheapestPrice?.calculated_price_number, priceBand)
      })
    : rawProducts

  const effectiveCount = hasClientFacets ? filtered.length : count
  const totalPages = Math.ceil(effectiveCount / PRODUCT_LIMIT)
  const products = hasClientFacets
    ? filtered.slice((page - 1) * PRODUCT_LIMIT, page * PRODUCT_LIMIT)
    : filtered

  if (products.length === 0) {
    if (northCatalog) {
      return (
        <section className={styles.empty} aria-label="Catalog results">
          <h2>{text(hasClientFacets ? "No fixtures match these filters." : "No fixtures on this page.")}</h2>
          <LocalizedClientLink href="/store">{text(hasClientFacets ? "Reset filters" : "Back to all lighting")}</LocalizedClientLink>
        </section>
      )
    }
    return (
      <div className="rounded-2xl border border-shop-border bg-white p-10 text-center">
        <p className="text-base font-medium text-grey-90 mb-2">
          {text("No fixtures match these filters.")}
        </p>
        <p className="text-xs text-grey-50 mb-5">
          {text("Try clearing a category or price filter to see our full collection.")}
        </p>
        <LocalizedClientLink
          href="/store"
          className="inline-flex rounded-full bg-shop-primary text-white px-5 py-2 text-xs font-medium"
        >
          {text("Reset filters")}
        </LocalizedClientLink>
      </div>
    )
  }

  return (
    <>
      {northCatalog && (
        <p className={styles.results} aria-live="polite" aria-atomic="true">
          {effectiveCount} {text(effectiveCount === 1 ? "fixture" : "fixtures")}
        </p>
      )}
      <ul
        className={northCatalog ? styles.grid : "grid grid-cols-2 w-full small:grid-cols-3 medium:grid-cols-4 gap-4 small:gap-6"}
        data-testid="products-list"
      >
        {products.map((p) => (
          <li key={p.id} className="min-w-0">
            <ProductPreview product={p} region={region} />
          </li>
        ))}
      </ul>
      {totalPages > 1 && (
        <Pagination
          data-testid="product-pagination"
          page={page}
          totalPages={totalPages}
        />
      )}
    </>
  )
}
