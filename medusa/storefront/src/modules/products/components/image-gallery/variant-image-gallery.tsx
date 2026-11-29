"use client"

import { HttpTypes } from "@medusajs/types"
import { useSearchParams } from "next/navigation"
import { useEffect, useMemo, useState } from "react"
import ImageGallery from "."

function normalizeToken(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "")
}

const resolveVariantImages = (
  product: HttpTypes.StoreProduct,
  selectedVariantId?: string
): { images: HttpTypes.StoreProductImage[]; preferredUrl?: string } => {
  const all = product.images ?? []
  if (!selectedVariantId || !product.variants || !all.length) {
    return { images: all }
  }

  const variant = product.variants.find((v) => v.id === selectedVariantId)
  if (!variant) return { images: all }

  // 1. Check importer/publish-mapped image URLs first
  const imported = variant.metadata?.myfy_import as { image_urls?: string[] } | undefined
  let matched: HttpTypes.StoreProductImage[] = []
  if (imported?.image_urls?.length) {
    matched = all.filter((i) => imported.image_urls!.includes(i.url))
  }

  // 2. Check Medusa native variant.images
  if (!matched.length && variant.images?.length) {
    const ids = new Set(variant.images.map((i) => i.id))
    matched = all.filter((i) => ids.has(i.id))
  }

  // 3. Smart client-side fallback matching Color/Finish option value against image filename
  if (!matched.length && variant.options?.length) {
    const colorOpt = variant.options.find((o) =>
      /color|colour|finish/i.test(o.option?.title ?? "")
    ) ?? variant.options[variant.options.length - 1]
    const norm = colorOpt?.value ? normalizeToken(colorOpt.value) : ""
    if (norm.length >= 3) {
      matched = all.filter((img) => {
        const file = img.url.split("/").pop()?.split("?")[0] ?? ""
        return normalizeToken(file).includes(norm)
      })
    }
  }

  if (!matched.length) return { images: all }

  // Place matched variant images first while preserving full gallery browsing
  const matchedSet = new Set(matched.map((m) => m.url))
  const ordered = [...matched, ...all.filter((i) => !matchedSet.has(i.url))]
  return { images: ordered, preferredUrl: matched[0]?.url }
}

const VariantImageGallery = ({
  product,
}: {
  product: HttpTypes.StoreProduct
}) => {
  const searchParams = useSearchParams()
  const [isMounted, setIsMounted] = useState(false)

  useEffect(() => setIsMounted(true), [])

  const variantId = isMounted ? searchParams.get("v_id") ?? undefined : undefined
  const { images, preferredUrl } = useMemo(
    () => resolveVariantImages(product, variantId),
    [product, variantId]
  )

  return <ImageGallery images={images} product={product} preferredUrl={preferredUrl} />
}

export default VariantImageGallery
