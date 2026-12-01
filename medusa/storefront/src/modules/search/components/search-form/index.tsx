import { clx } from "@modules/common/components/ui"
import { label } from "@lib/market/labels"
import type { ShopLanguage } from "@lib/market/preferences"

type SearchFormProps = {
  countryCode: string
  language?: ShopLanguage
  defaultValue?: string
  className?: string
}

/** Plain GET form so search works without JavaScript and for browser agents. */
const SearchForm = ({ countryCode, defaultValue, className, language = "en" }: SearchFormProps) => (
  <form
    role="search"
    method="get"
    action={`/${countryCode}/search`}
    className={clx("flex gap-2", className)}
    {...{
      toolname: "search_products",
      tooldescription: "Search the store's products by keyword",
    }}
  >
    <label htmlFor="search-q" className="sr-only">
      {label(language,"Search products")}
    </label>
    <input
      id="search-q"
      type="search"
      name="q"
      defaultValue={defaultValue}
      placeholder={label(language,"Search products")}
      className="min-w-0 w-full flex-1 h-10 px-4 border rounded-md border-ui-border-base bg-ui-bg-field txt-compact-medium"
    />
    <button
      type="submit"
      className="h-10 px-4 rounded-md bg-black text-white hover:bg-gray-800"
    >
      {label(language,"Search")}
    </button>
  </form>
)

export default SearchForm
