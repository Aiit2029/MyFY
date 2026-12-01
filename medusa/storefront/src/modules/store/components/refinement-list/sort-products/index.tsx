"use client"

import FilterRadioGroup from "@modules/common/components/filter-radio-group"
import { useShopLanguage } from "@lib/market/context"
import { label } from "@lib/market/labels"

export type SortOptions = "price_asc" | "price_desc" | "created_at" | "relevance" | "title"

type SortProductsProps = {
  sortBy: SortOptions
  setQueryParams: (name: string, value: string) => void
  "data-testid"?: string
}

const sortOptions = [
  { value: "relevance", label: "Relevance" },
  { value: "title", label: "Title" },
  {
    value: "created_at",
    label: "Latest Arrivals",
  },
  {
    value: "price_asc",
    label: "Price: Low -> High",
  },
  {
    value: "price_desc",
    label: "Price: High -> Low",
  },
]

const SortProducts = ({
  "data-testid": dataTestId,
  sortBy,
  setQueryParams,
}: SortProductsProps) => {
  const language = useShopLanguage()
  const handleChange = (value: string) => {
    setQueryParams("sortBy", value as SortOptions)
  }

  return (
    <FilterRadioGroup
      title={label(language,"Sort by")}
      items={sortOptions.map(option => ({...option, label:label(language,option.label)}))}
      value={sortBy}
      handleChange={handleChange}
      data-testid={dataTestId}
    />
  )
}

export default SortProducts
