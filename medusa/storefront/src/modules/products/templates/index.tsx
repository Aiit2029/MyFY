import { sanitizeDescription, hasDescriptionHtml, localMediaOrigins } from '@lib/util/sanitize-description'
import React, { Suspense } from "react"

import VariantImageGallery from "@modules/products/components/image-gallery/variant-image-gallery"
import ProductActions from "@modules/products/components/product-actions"
import ProductOnboardingCta from "@modules/products/components/product-onboarding-cta"
import ProductTabs from "@modules/products/components/product-tabs"
import RelatedProducts from "@modules/products/components/related-products"
import ProductInfo from "@modules/products/templates/product-info"
import SkeletonRelatedProducts from "@modules/skeletons/templates/skeleton-related-products"
import { notFound } from "next/navigation"
import { HttpTypes } from "@medusajs/types"

type ProductTemplateProps = {
  product: HttpTypes.StoreProduct
  region: HttpTypes.StoreRegion
  countryCode: string
}

const ProductTemplate: React.FC<ProductTemplateProps> = ({
  product,
  region,
  countryCode,
}) => {
  if (!product || !product.id) {
    return notFound()
  }

  const allowedHttpOrigins = localMediaOrigins(
    process.env.MEDUSA_BACKEND_URL || process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL
  )

  return (
    <div className="bg-white text-grey-90 min-w-0 pb-28 small:pb-0">
      <div
        className="content-container grid grid-cols-1 small:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-8 py-6 relative"
        data-testid="product-container"
      >
        <div className="w-full min-w-0 relative">
          <VariantImageGallery product={product} />
        </div>
        <div className="flex flex-col min-w-0 w-full gap-y-6">
          <ProductInfo product={product} />
          <ProductOnboardingCta />
          <ProductActions product={product} region={region} />
          <ProductTabs product={product} />
        </div>
      </div>
      <section className="content-container py-8 min-w-0" aria-label="Product description">
        <h2 className="max-w-[760px] mx-auto mb-6 text-2xl">Description</h2>
        {hasDescriptionHtml(product.description ?? '') ?
          <div className="product-description" data-testid="product-description" dangerouslySetInnerHTML={{__html:sanitizeDescription(product.description ?? '', { allowedHttpOrigins })}} /> :
          <div className="product-description whitespace-pre-line" data-testid="product-description">{product.description}</div>}
      </section>
      <div
        className="content-container my-16 small:my-32"
        data-testid="related-products-container"
      >
        <Suspense fallback={<SkeletonRelatedProducts />}>
          <RelatedProducts product={product} countryCode={countryCode} />
        </Suspense>
      </div>
    </div>
  )
}

export default ProductTemplate
