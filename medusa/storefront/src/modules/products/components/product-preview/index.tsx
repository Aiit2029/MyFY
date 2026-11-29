import { imageAlt } from "@lib/util/image-alt"
import { getProductPrice } from "@lib/util/get-product-price"
import { HttpTypes } from "@medusajs/types"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import Image from "next/image"
import PlaceholderImage from "@modules/common/icons/placeholder-image"
import PreviewPrice from "./price"

export default async function ProductPreview({
  product,
  region: _region,
}: {
  product: HttpTypes.StoreProduct
  isFeatured?: boolean
  region: HttpTypes.StoreRegion
}) {
  const { cheapestPrice } = getProductPrice({
    product,
  })

  const primaryImage = product.thumbnail || product.images?.[0]?.url
  const hoverImage = product.images?.find((img) => img.url && img.url !== primaryImage)?.url
  const variantCount = product.variants?.length ?? 0
  const colorOption = product.options?.find((o) =>
    /color|colour/i.test(o.title ?? "")
  )
  const colorCount = colorOption?.values?.length ?? 0

  return (
    <LocalizedClientLink href={`/products/${product.handle}`} className="group block h-full">
      <div
        className="h-full flex flex-col bg-white text-grey-90 rounded-2xl border border-shop-border/80 overflow-hidden transition-all duration-300 group-hover:shadow-lg group-hover:-translate-y-0.5"
        data-testid="product-wrapper"
      >
        <div className="relative aspect-square w-full overflow-hidden bg-[#f3f2ee]">
          {primaryImage ? (
            <>
              <Image
                src={primaryImage}
                alt={imageAlt(product, primaryImage)}
                fill
                sizes="(max-width: 576px) 50vw, (max-width: 1024px) 33vw, 25vw"
                className={`object-cover object-center transition-all duration-500 ${
                  hoverImage ? "group-hover:opacity-0" : "group-hover:scale-105"
                }`}
              />
              {hoverImage && (
                <Image
                  src={hoverImage}
                  alt=""
                  aria-hidden="true"
                  fill
                  sizes="(max-width: 576px) 50vw, (max-width: 1024px) 33vw, 25vw"
                  className="object-cover object-center opacity-0 transition-all duration-500 group-hover:opacity-100 group-hover:scale-105"
                />
              )}
            </>
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <PlaceholderImage size={24} />
            </div>
          )}

          {colorCount > 1 ? (
            <span className="absolute bottom-2.5 left-2.5 rounded-full bg-white/90 backdrop-blur-sm px-2.5 py-0.5 text-[11px] font-medium text-grey-80 shadow-sm">
              {colorCount} finishes
            </span>
          ) : variantCount > 1 ? (
            <span className="absolute bottom-2.5 left-2.5 rounded-full bg-white/90 backdrop-blur-sm px-2.5 py-0.5 text-[11px] font-medium text-grey-80 shadow-sm">
              {variantCount} options
            </span>
          ) : null}
        </div>

        <div className="flex flex-1 flex-col justify-between gap-2.5 p-4 min-w-0">
          <h3
            className="text-sm font-medium text-grey-90 line-clamp-2 leading-snug group-hover:text-shop-primary transition-colors"
            data-testid="product-title"
          >
            {product.title}
          </h3>
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="text-sm font-semibold text-grey-90">
              {cheapestPrice && <PreviewPrice price={cheapestPrice} />}
            </div>
            <span className="text-[11px] text-grey-50 group-hover:text-shop-primary transition-colors">
              View →
            </span>
          </div>
        </div>
      </div>
    </LocalizedClientLink>
  )
}
