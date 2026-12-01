import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { label } from "@lib/market/labels"
import type { ShopLanguage } from "@lib/market/preferences"

export default function Search({ language = "en" }: { language?: ShopLanguage }) {
  return <LocalizedClientLink href="/search" data-testid="nav-search-link">{label(language,"Search")}</LocalizedClientLink>
}
