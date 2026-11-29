import LocalizedClientLink from "@modules/common/components/localized-client-link"
import PaginatedProducts from "./paginated-products"
import RefinementList from "@modules/store/components/refinement-list"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"
import SearchForm from "@modules/search/components/search-form"

const CATEGORY_PILLS = [
  { id: "all", label: "All Lighting" },
  { id: "pendant", label: "Pendant Lights" },
  { id: "ceiling", label: "Ceiling Lights" },
  { id: "wall", label: "Wall Lights" },
  { id: "table", label: "Table & Objects" },
]

export default async function StoreTemplate({
  countryCode,
  sortBy,
  page,
  category = "all",
  priceBand = "all",
  currencyCode = "usd",
}: {
  countryCode: string
  sortBy: SortOptions
  page: number
  category?: string
  priceBand?: string
  currencyCode?: string
}) {
  const sym = currencyCode.toLowerCase() === "eur" ? "€" : "$"
  const pricePills = [
    { id: "all", label: "All Prices" },
    { id: "under100", label: `Under ${sym}100` },
    { id: "100to180", label: `${sym}100 – ${sym}180` },
    { id: "over180", label: `${sym}180+` },
  ]

  const buildFilterHref = (next: { category?: string; price?: string }) => {
    const p = new URLSearchParams()
    const cat = next.category ?? category
    const pr = next.price ?? priceBand
    if (cat && cat !== "all") p.set("category", cat)
    if (pr && pr !== "all") p.set("price", pr)
    if (sortBy && sortBy !== "relevance") p.set("sortBy", sortBy)
    const qs = p.toString()
    return qs ? `/store?${qs}` : "/store"
  }

  return (
    <div className="bg-shop-bg min-h-[70vh] py-8 small:py-12" data-testid="category-container">
      <div className="content-container">
        <div className="mb-8 flex flex-col gap-3">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary">
            Forlz North Catalog
          </p>
          <h1
            className="font-shop-heading text-3xl small:text-4xl font-normal text-grey-90"
            data-testid="store-page-title"
          >
            All Lighting
          </h1>
          <SearchForm countryCode={countryCode} className="mt-2 max-w-xl" />
        </div>

        {/* P1-7: Category & Price Facet Filter Bar */}
        <div className="mb-8 rounded-2xl border border-shop-border bg-white p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-grey-50 mr-1">
              Category:
            </span>
            {CATEGORY_PILLS.map((c) => {
              const active = category === c.id
              return (
                <LocalizedClientLink
                  key={c.id}
                  href={buildFilterHref({ category: c.id })}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition ${
                    active
                      ? "bg-shop-primary text-white border-shop-primary"
                      : "bg-shop-bg/50 text-grey-70 border-shop-border hover:border-shop-primary"
                  }`}
                >
                  {c.label}
                </LocalizedClientLink>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-grey-10">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-grey-50 mr-1">
              Price:
            </span>
            {pricePills.map((p) => {
              const active = priceBand === p.id
              return (
                <LocalizedClientLink
                  key={p.id}
                  href={buildFilterHref({ price: p.id })}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition ${
                    active
                      ? "bg-shop-primary text-white border-shop-primary"
                      : "bg-shop-bg/50 text-grey-70 border-shop-border hover:border-shop-primary"
                  }`}
                >
                  {p.label}
                </LocalizedClientLink>
              )
            })}
            {(category !== "all" || priceBand !== "all") && (
              <LocalizedClientLink
                href="/store"
                className="ml-auto text-xs underline text-shop-primary hover:opacity-80"
              >
                Reset filters
              </LocalizedClientLink>
            )}
          </div>
        </div>

        <div className="flex flex-col small:flex-row small:items-start gap-8">
          <RefinementList sortBy={sortBy} hideOptionsPicker />
          <div className="w-full min-w-0">
            <PaginatedProducts
              countryCode={countryCode}
              sortBy={sortBy}
              page={page}
              category={category}
              priceBand={priceBand}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
