import type { HttpTypes } from "@medusajs/types"
import { descriptionText } from "./sanitize-description.ts"

const TORVELLA_HANDLE =
  "torvella-round-ceiling-light-sculptural-disc-flush-mount-modern-natural-bedroom-lighting"

export function normalizeProductDescription(product: HttpTypes.StoreProduct): HttpTypes.StoreProduct {
  if (
    product.handle !== TORVELLA_HANDLE ||
    !/\bLight Source\s*:?\s*Integrated LED\b/i.test(descriptionText(product.description))
  ) {
    return product
  }

  const correctCopy = (text: string) => text.replace(
    /Bulbs are not included and need to be purchased separately\./gi,
    "Integrated LED light source is built in and included."
  )
  return {
    ...product,
    description: correctCopy(product.description ?? ""),
    ...(typeof product.metadata?.seo_description === "string" ? {
      metadata: { ...product.metadata, seo_description: correctCopy(product.metadata.seo_description) },
    } : {}),
  }
}
