import { Metadata } from "next"
import { notFound } from "next/navigation"

import { getRegion } from "@lib/data/regions"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"
import StoreTemplate from "@modules/store/templates"

export const metadata: Metadata = {
  title: "Store",
  description: "Explore all of our products.",
}

export default async function StorePage(props: {
  params: Promise<{ countryCode: string }>
  searchParams: Promise<{ sortBy?: string; page?: string }>
}) {
  const { countryCode } = await props.params
  const region = await getRegion(countryCode)

  if (!region) {
    notFound()
  }

  const query = await props.searchParams
  const sortBy = (["relevance", "created_at", "price_asc", "price_desc", "title"].includes(query.sortBy ?? "") ? query.sortBy : "relevance") as SortOptions
  const page = Math.max(1, Math.floor(Number(query.page) || 1))
  return <StoreTemplate countryCode={countryCode} sortBy={sortBy} page={page} />
}
