import type { VariantPrice } from "types/global"
import { convertToLocale } from "./money"

type CatalogQuote = {
  calculated_amount?: number | null
  original_amount?: number | null
  currency_code?: string | null
  calculated_price?: { price_list_type?: string | null } | null
}

const validAmount = (amount: unknown): amount is number =>
  typeof amount === "number" && Number.isFinite(amount) && amount >= 0

export function northCatalogPrice(
  variants: readonly { calculated_price?: CatalogQuote | null }[] | null | undefined,
  currency: string,
  locale = "en-US"
): { cheapestPrice: VariantPrice | null; hasPriceRange: boolean } {
  const code = currency.toLowerCase()
  let lowest = Infinity
  let highest = -Infinity
  let selected: CatalogQuote | undefined
  for (const variant of variants ?? []) {
    const quote = variant.calculated_price
    const amount = quote?.calculated_amount
    if (!quote || quote.currency_code?.toLowerCase() !== code || !validAmount(amount)) continue
    if (amount < lowest) {
      lowest = amount
      selected = quote
    }
    highest = Math.max(highest, amount)
  }
  if (!selected) return { cheapestPrice: null, hasPriceRange: false }

  const original = validAmount(selected.original_amount) ? selected.original_amount : lowest
  const sale = selected.calculated_price?.price_list_type === "sale" && original > lowest
  return {
    cheapestPrice: {
      calculated_price_number: lowest,
      calculated_price: convertToLocale({ amount: lowest, currency_code: code, locale }),
      original_price_number: original,
      original_price: convertToLocale({ amount: original, currency_code: code, locale }),
      currency_code: code,
      price_type: sale ? "sale" : "default",
      percentage_diff: sale ? ((1 - lowest / original) * 100).toFixed() : "0",
    },
    hasPriceRange: highest > lowest,
  }
}
