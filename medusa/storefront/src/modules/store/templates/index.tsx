import PaginatedProducts from "./paginated-products"
import RefinementList from "@modules/store/components/refinement-list"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"
import SearchForm from "@modules/search/components/search-form"

export default async function StoreTemplate({ countryCode, sortBy, page }: {
  countryCode: string; sortBy: SortOptions; page: number
}) {
  return <div className="py-6 content-container" data-testid="category-container">
    <h1 className="mb-8 text-2xl-semi" data-testid="store-page-title">All products</h1>
    <SearchForm countryCode={countryCode} className="mb-8 max-w-xl" />
    <div className="flex flex-col small:flex-row small:items-start gap-6">
      <RefinementList sortBy={sortBy} hideOptionsPicker />
      <div className="w-full min-w-0"><PaginatedProducts countryCode={countryCode} sortBy={sortBy} page={page} /></div>
    </div>
  </div>
}
