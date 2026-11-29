import { HttpTypes } from "@medusajs/types"
import { Heading } from "@modules/common/components/ui"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

type ProductInfoProps = {
  product: HttpTypes.StoreProduct
}

const ProductInfo = ({ product }: ProductInfoProps) => {
  const isFlagship = product.handle.includes("danish-design-pendant-light")

  return (
    <div id="product-info" className="flex flex-col gap-y-3">
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-shop-primary">
        <span>Forlz North</span>
        <span>·</span>
        {product.collection ? (
          <LocalizedClientLink
            href={`/collections/${product.collection.handle}`}
            className="hover:underline"
          >
            {product.collection.title}
          </LocalizedClientLink>
        ) : (
          <span>{isFlagship ? "Layora Signature Series" : "Architectural Lighting"}</span>
        )}
      </div>

      <Heading
        level="h1"
        className="font-shop-heading break-words text-2xl small:text-3xl leading-snug text-grey-90 font-normal"
        data-testid="product-title"
      >
        {product.title}
      </Heading>

      {isFlagship && (
        <p className="text-sm text-grey-60 leading-relaxed">
          Concentric anti-glare Nordic pendant crafted from layered spun aluminum. Sculptural
          character in daylight; warm, shielded illumination after dark.
        </p>
      )}
    </div>
  )
}

export default ProductInfo
