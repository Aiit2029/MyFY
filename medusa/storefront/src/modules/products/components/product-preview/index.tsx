import { imageAlt } from "@lib/util/image-alt"
import { getShopLanguage } from "@lib/market/server"
import { label } from "@lib/market/labels"
import { languageTags } from "@lib/market/preferences"
import { northCatalogPrice } from "@lib/util/north-catalog-price"
import { HttpTypes } from "@medusajs/types"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import Image from "next/image"
import PlaceholderImage from "@modules/common/icons/placeholder-image"
import { getTheme } from "@themes"
import PreviewPrice from "./price"
import styles from "./north-card.module.css"

export default async function ProductPreview({
  product,
  region,
}: {
  product: HttpTypes.StoreProduct
  isFeatured?: boolean
  region: HttpTypes.StoreRegion
}) {
  const isNorth = getTheme().id === "forlz-north"
  const language = await getShopLanguage()
  const { cheapestPrice, hasPriceRange } = northCatalogPrice(product.variants, region.currency_code, languageTags[language])

  const primaryImage = product.thumbnail || product.images?.[0]?.url
  const hoverImage = product.images?.find((img) => img.url && img.url !== primaryImage)?.url
  const variantCount = product.variants?.length ?? 0
  const colorOption = product.options?.find((o) =>
    /color|colour/i.test(o.title ?? "")
  )
  const colorCount = colorOption?.values?.length ?? 0
  const sizes = isNorth
    ? "(max-width: 736px) 50vw, (max-width: 1040px) 33vw, 25vw"
    : "(max-width: 576px) 50vw, (max-width: 1024px) 33vw, 25vw"
  const choices = colorCount > 1 ? `${colorCount} ${label(language,"finishes")}` : variantCount > 1 ? `${variantCount} ${label(language,"options")}` : null

  return (
    <LocalizedClientLink href={`/products/${product.handle}`} className={isNorth ? styles.card : "group block h-full"}>
      <div
        className={isNorth ? styles.wrapper : "h-full flex flex-col bg-white text-grey-90 rounded-2xl border border-shop-border/80 overflow-hidden transition-all duration-300 group-hover:shadow-lg group-hover:-translate-y-0.5"}
        data-testid="product-wrapper"
      >
        <div className={isNorth ? styles.media : "relative aspect-square w-full overflow-hidden bg-[#f3f2ee]"}>
          {primaryImage ? (
            <>
              <Image
                src={primaryImage}
                alt={imageAlt(product, primaryImage)}
                fill
                sizes={sizes}
                className={isNorth ? styles.primaryImage : `object-cover object-center transition-all duration-500 ${
                  hoverImage ? "group-hover:opacity-0" : "group-hover:scale-105"
                }`}
              />
              {hoverImage && (
                <Image
                  src={hoverImage}
                  alt=""
                  aria-hidden="true"
                  fill
                  sizes={sizes}
                  className={isNorth ? styles.alternateImage : "object-cover object-center opacity-0 transition-all duration-500 group-hover:opacity-100 group-hover:scale-105"}
                />
              )}
            </>
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <PlaceholderImage size={24} />
            </div>
          )}

          {!isNorth && choices && (
            <span className="absolute bottom-2.5 left-2.5 rounded-full bg-white/90 backdrop-blur-sm px-2.5 py-0.5 text-[11px] font-medium text-grey-80 shadow-sm">
              {choices}
            </span>
          )}
        </div>

        <div className={isNorth ? styles.caption : "flex flex-1 flex-col justify-between gap-2.5 p-4 min-w-0"}>
          <h3
            className={isNorth ? styles.title : "text-sm font-medium text-grey-90 line-clamp-2 leading-snug group-hover:text-shop-primary transition-colors"}
            data-testid="product-title"
          >
            {product.title}
          </h3>
          <div className={isNorth ? styles.meta : "flex items-center justify-between gap-2 pt-1"}>
            <div className={isNorth ? styles.price : "text-sm font-semibold text-grey-90"}>
              {isNorth && hasPriceRange && cheapestPrice && <span>{label(language,"From")}</span>}
              {cheapestPrice ? (
                <PreviewPrice price={cheapestPrice} isNorth={isNorth} />
              ) : <span className={styles.choices}>{label(language,"Price unavailable")}</span>}
            </div>
            {isNorth ? (
              choices && <span className={styles.choices}>{choices}</span>
            ) : (
              <span className="text-[11px] text-grey-50 group-hover:text-shop-primary transition-colors">{label(language,"View")} →</span>
            )}
          </div>
        </div>
      </div>
    </LocalizedClientLink>
  )
}
