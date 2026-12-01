import LocalizedClientLink from "@modules/common/components/localized-client-link"
import PaginatedProducts from "./paginated-products"
import RefinementList from "@modules/store/components/refinement-list"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"
import SearchForm from "@modules/search/components/search-form"
import { getTheme } from "@themes"
import styles from "./north-catalog.module.css"
import { label } from "@lib/market/labels"
import { getShopLanguage } from "@lib/market/server"
import { languageTags } from "@lib/market/preferences"

const CATEGORY_PILLS = [
  { id: "all", label: "All Lighting" },
  { id: "pendant", label: "Pendant Lights" },
  { id: "ceiling", label: "Ceiling Lights" },
  { id: "wall", label: "Wall Lights" },
  { id: "table", label: "Table & Objects" },
]

const NORTH_SORT_OPTIONS: { id: SortOptions; label: string }[] = [
  { id: "relevance", label: "Relevance" },
  { id: "title", label: "Title" },
  { id: "created_at", label: "Newest" },
  { id: "price_asc", label: "Price: low to high" },
  { id: "price_desc", label: "Price: high to low" },
]

function NorthFacet({ label, links, selected, sort = false }: {
  label: string
  links: { id: string; label: string; href: string }[]
  selected: string
  sort?: boolean
}) {
  return (
    <nav aria-label={label} className={styles.facet}>
      <span className={styles.facetLabel}>{label}</span>
      <ul className={styles.options}>
        {links.map((option) => (
          <li key={option.id}>
            <LocalizedClientLink
              href={option.href}
              aria-current={selected === option.id ? "true" : undefined}
              data-testid={sort ? "radio-label" : undefined}
              data-active={sort ? selected === option.id : undefined}
            >
              {option.label}
            </LocalizedClientLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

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
  const theme = getTheme()
  const language = await getShopLanguage(countryCode)
  const text = (value: string) => label(language, value)
  const format = new Intl.NumberFormat(languageTags[language], { style: "currency", currency: currencyCode, maximumFractionDigits: 0 })
  const pricePills = [
    { id: "all", label: text("All Prices") },
    { id: "under100", label: `${text("Under")} ${format.format(100)}` },
    { id: "100to180", label: `${format.format(100)} – ${format.format(180)}` },
    { id: "over180", label: `${text("Over")} ${format.format(180)}` },
  ]

  const buildFilterHref = (next: { category?: string; price?: string; sortBy?: SortOptions }) => {
    const p = new URLSearchParams()
    const cat = next.category ?? category
    const pr = next.price ?? priceBand
    if (cat && cat !== "all") p.set("category", cat)
    if (pr && pr !== "all") p.set("price", pr)
    const order = next.sortBy ?? sortBy
    if (order && order !== "relevance") p.set("sortBy", order)
    const qs = p.toString()
    return qs ? `/store?${qs}` : "/store"
  }

  if (getTheme().id === "forlz-north") {
    return (
      <div className={styles.catalog} data-testid="category-container">
        <div className={styles.inner}>
          <header className={styles.heading}>
            <h1 data-testid="store-page-title">{text("All Lighting")}</h1>
            <SearchForm language={language} countryCode={countryCode} className={styles.search} />
          </header>
          <div className={styles.facets}>
            <NorthFacet
              label={text("Category")}
              selected={category}
              links={CATEGORY_PILLS.map((option) => ({ ...option, label: text(option.label), href: buildFilterHref({ category: option.id }) }))}
            />
            <NorthFacet
              label={text("Price")}
              selected={priceBand}
              links={pricePills.map((option) => ({
                ...option,
                href: buildFilterHref({ price: option.id }),
              }))}
            />
            <NorthFacet
              label={text("Sort by")}
              selected={sortBy}
              links={NORTH_SORT_OPTIONS.map((option) => ({ ...option, label: text(option.label), href: buildFilterHref({ sortBy: option.id }) }))}
              sort
            />
            {(category !== "all" || priceBand !== "all") && (
              <LocalizedClientLink className={styles.reset} href={buildFilterHref({ category: "all", price: "all" })}>
                {text("Reset filters")}
              </LocalizedClientLink>
            )}
          </div>
          <PaginatedProducts countryCode={countryCode} sortBy={sortBy} page={page} category={category} priceBand={priceBand} northCatalog />
        </div>
      </div>
    )
  }

  return (
    <div className="bg-shop-bg min-h-[70vh] py-8 small:py-12" data-testid="category-container">
      <div className="content-container">
        <div className="mb-8 flex flex-col gap-3">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary">
            {`${theme.storeName} ${text("Catalog")}`}
          </p>
          <h1
            className="font-shop-heading text-3xl small:text-4xl font-normal text-grey-90"
            data-testid="store-page-title"
          >
            {text(theme.id === "forlz-craft" ? "Collection" : "All Lighting")}
          </h1>
          <SearchForm language={language} countryCode={countryCode} className="mt-2 max-w-xl" />
        </div>

        {/* P1-7: Category & Price Facet Filter Bar */}
        <div className="mb-8 rounded-2xl border border-shop-border bg-white p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-grey-50 mr-1">
              {text("Category")}:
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
                  {text(c.id === "all" && theme.id === "forlz-craft" ? "Collection" : c.label)}
                </LocalizedClientLink>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-grey-10">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-grey-50 mr-1">
              {text("Price")}:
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
                {text("Reset filters")}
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
