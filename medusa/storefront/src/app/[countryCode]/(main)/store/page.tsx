import { Metadata } from "next"
import { notFound } from "next/navigation"
import { getRegion } from "@lib/data/regions"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"
import StoreTemplate from "@modules/store/templates"

export const metadata: Metadata = {
  title: "All Lighting",
  description: "Explore Forlz North architectural pendant lights, ceiling flush mounts, wall sconces, and table lamps.",
}

export default async function StorePage(props: {
  params: Promise<{ countryCode: string }>
  searchParams: Promise<{
    sortBy?: string
    page?: string
    category?: string
    price?: string
  }>
}) {
  const { countryCode } = await props.params
  const region = await getRegion(countryCode)

  if (!region) {
    notFound()
  }

  const query = await props.searchParams
  const sortBy = (
    ["relevance", "created_at", "price_asc", "price_desc", "title"].includes(query.sortBy ?? "")
      ? query.sortBy
      : "relevance"
  ) as SortOptions
  const page = Math.max(1, Math.floor(Number(query.page) || 1))
  const category = (query.category || "all").toLowerCase()
  const priceBand = (query.price || "all").toLowerCase()

  return (
    <StoreTemplate
      countryCode={countryCode}
      sortBy={sortBy}
      page={page}
      category={category}
      priceBand={priceBand}
      currencyCode={region.currency_code}
    />
  )
}
