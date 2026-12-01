import { Metadata } from "next"
import { notFound } from "next/navigation"
import { listProducts } from "@lib/data/products"
import { getRegion } from "@lib/data/regions"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import ProductPreview from "@modules/products/components/product-preview"
import SearchForm from "@modules/search/components/search-form"
import { getShopLanguage } from "@lib/market/server"
import { label } from "@lib/market/labels"
import { getTheme } from "@themes"

const RESULT_LIMIT = 24

const QUICK_CATEGORIES = [
  { label: "Pendant Lights", q: "pendant" },
  { label: "Ceiling Lights", q: "ceiling" },
  { label: "Wall Lights", q: "wall" },
  { label: "Table Lamps", q: "table" },
  { label: "Sculptures & Decor", q: "sculpture" },
]

type Props = {
  params: Promise<{ countryCode: string }>
  searchParams: Promise<{ q?: string | string[] }>
}

const getQuery = (q?: string | string[]) =>
  (Array.isArray(q) ? q[0] : q)?.trim().slice(0, 200) ?? ""

export async function generateMetadata(props: Props): Promise<Metadata> {
  const query = getQuery((await props.searchParams).q)
  return {
    title: query ? `Search results for "${query}"` : "Search Lighting",
    robots: { index: false, follow: true },
  }
}

export default async function SearchPage(props: Props) {
  const { countryCode } = await props.params
  const language = await getShopLanguage(countryCode)
  const text = (value: string) => label(language, value)
  const catalogName = text(getTheme().id === "forlz-craft" ? "Collection" : "All Lighting")
  const query = getQuery((await props.searchParams).q)

  const region = await getRegion(countryCode)
  if (!region) {
    notFound()
  }

  const { response } = query
    ? await listProducts({
        countryCode,
        queryParams: { q: query, limit: RESULT_LIMIT },
      })
    : { response: { products: [], count: 0 } }

  // P1-6: Prevent description-only cross-category leakage (e.g. a flush mount ceiling light
  // whose HTML mentions "Single Pendant Size" leaking into `q=pendant`).
  const lowerQ = query.toLowerCase()
  const titleMatched = query
    ? response.products.filter((p) => {
        const hay = `${p.title ?? ""} ${p.handle ?? ""}`.toLowerCase()
        return hay.includes(lowerQ)
      })
    : []
  const products =
    titleMatched.length > 0 ? titleMatched : response.products

  return (
    <div className="bg-shop-bg min-h-[70vh] py-8 small:py-12" data-testid="search-container">
      <div className="content-container">
        <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-2 text-xs text-grey-50">
          <LocalizedClientLink href="/" className="hover:text-shop-primary">
            {text("Home")}
          </LocalizedClientLink>
          <span>/</span>
          <LocalizedClientLink href="/store" className="hover:text-shop-primary">
            {catalogName}
          </LocalizedClientLink>
          <span>/</span>
          <span className="text-grey-90 font-medium">{text("Search")}</span>
        </nav>

        <h1 className="font-shop-heading text-3xl font-normal text-grey-90 mb-5">
          {query ? `${text("Search results")} · ${query}` : text("Search products")}
        </h1>

        <SearchForm language={language} countryCode={countryCode} defaultValue={query} className="mb-5 max-w-xl" />

        <div className="flex flex-wrap items-center gap-2 mb-8">
          <span className="text-xs text-grey-50 mr-1">{text("Popular categories:")}</span>
          {QUICK_CATEGORIES.map((c) => {
            const active = lowerQ === c.q
            return (
              <LocalizedClientLink
                key={c.q}
                href={`/search?q=${encodeURIComponent(c.q)}`}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition ${
                  active
                    ? "bg-shop-primary text-white border-shop-primary"
                    : "bg-white text-grey-70 border-shop-border hover:border-shop-primary"
                }`}
              >
                {text(c.label)}
              </LocalizedClientLink>
            )
          })}
          <LocalizedClientLink
            href="/store"
            className="rounded-full px-3.5 py-1.5 text-xs font-medium border border-shop-border bg-white text-grey-70 hover:border-shop-primary transition"
          >
            {catalogName} →
          </LocalizedClientLink>
        </div>

        {query && (
          <p className="text-xs text-grey-60 mb-6">
            {products.length} {text(products.length === 1 ? "fixture" : "fixtures")} · {query}
          </p>
        )}

        {query && products.length === 0 ? (
          <div className="rounded-2xl border border-shop-border bg-white p-10 text-center">
            <p className="text-base text-grey-80 font-medium mb-2">
              {text("No search results")} · {query}
            </p>
            <p className="text-sm text-grey-50 mb-5">
              {text("Try a different search term.")}
            </p>
            <LocalizedClientLink
              href="/store"
              className="inline-flex rounded-full bg-shop-primary text-white px-6 py-2.5 text-xs font-medium hover:opacity-90"
            >
              {catalogName}
            </LocalizedClientLink>
          </div>
        ) : (
          <ul
            className="grid grid-cols-2 w-full small:grid-cols-3 medium:grid-cols-4 gap-4 small:gap-6"
            data-testid="search-results"
          >
            {products.map((product) => (
              <li key={product.id} className="min-w-0">
                <ProductPreview product={product} region={region} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
