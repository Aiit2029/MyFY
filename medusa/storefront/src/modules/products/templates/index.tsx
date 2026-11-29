import {
  sanitizeDescription,
  hasDescriptionHtml,
  localMediaOrigins,
} from "@lib/util/sanitize-description"
import React, { Suspense } from "react"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import VariantImageGallery from "@modules/products/components/image-gallery/variant-image-gallery"
import ProductActions from "@modules/products/components/product-actions"
import ProductOnboardingCta from "@modules/products/components/product-onboarding-cta"
import ProductTabs from "@modules/products/components/product-tabs"
import RelatedProducts from "@modules/products/components/related-products"
import FlagshipEditorial from "@modules/products/components/flagship-editorial"
import ProductInfo from "@modules/products/templates/product-info"
import SkeletonRelatedProducts from "@modules/skeletons/templates/skeleton-related-products"
import { notFound } from "next/navigation"
import { HttpTypes } from "@medusajs/types"

const FLAGSHIP_HANDLE =
  "danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room"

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
  const isFlagship = product.handle === FLAGSHIP_HANDLE
  const rawDescription = product.description ?? ""
  const isIntegratedLedFixture =
    /integrated\s+led|built-in\s+led|led\s+strip/i.test(rawDescription)
  const cleanedDescription = isIntegratedLedFixture
    ? rawDescription.replace(
        /Bulbs?\s+are\s+not\s+included[^<.]*\.?/gi,
        "Integrated LED light source is built in and included (covered by our 6-month LED warranty)."
      )
    : rawDescription

  return (
    <div className="bg-white text-grey-90 min-w-0 max-w-full overflow-x-clip pb-32 small:pb-0">
      {/* Breadcrumb Bar */}
      <div className="border-b border-shop-border/60 bg-shop-bg/50">
        <nav
          aria-label="Breadcrumb"
          className="content-container py-3 flex items-center gap-2 text-xs text-grey-50 overflow-x-auto whitespace-nowrap"
        >
          <LocalizedClientLink href="/" className="hover:text-shop-primary">
            Home
          </LocalizedClientLink>
          <span>/</span>
          <LocalizedClientLink href="/store" className="hover:text-shop-primary">
            All Lighting
          </LocalizedClientLink>
          <span>/</span>
          <span className="text-grey-90 font-medium truncate">{product.title}</span>
        </nav>
      </div>

      {/* Main Split PDP Gallery + Sticky Buy Box */}
      <div
        className="content-container grid grid-cols-1 small:grid-cols-[minmax(0,1.18fr)_minmax(0,0.82fr)] gap-10 small:gap-14 py-8 small:py-12 relative items-start"
        data-testid="product-container"
      >
        <div className="w-full min-w-0 relative">
          <VariantImageGallery product={product} />
        </div>
        <div className="flex flex-col min-w-0 w-full gap-y-6 small:sticky small:top-24">
          <ProductInfo product={product} />
          <ProductOnboardingCta />
          <ProductActions product={product} region={region} />
          <ProductTabs product={product} />
        </div>
      </div>

      {/* Flagship Editorial Showcase OR Enhanced Sanitized Rich Description */}
      {isFlagship ? (
        <FlagshipEditorial />
      ) : (
        <section
          className="border-t border-shop-border bg-shop-bg/35 py-12 small:py-16 min-w-0"
          aria-label="Product description"
        >
          <div className="content-container">
            <div className="max-w-4xl mx-auto">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary mb-2">
                Fixture Details &amp; Story
              </p>
              <h2 className="font-shop-heading mb-8 text-2xl small:text-3xl font-normal text-grey-90">
                Design, Dimensions &amp; Materials
              </h2>
            </div>
            {hasDescriptionHtml(cleanedDescription) ? (
              <div
                className="product-description"
                data-testid="product-description"
                dangerouslySetInnerHTML={{
                  __html: sanitizeDescription(cleanedDescription, {
                    allowedHttpOrigins,
                  }),
                }}
              />
            ) : (
              <div
                className="product-description whitespace-pre-line"
                data-testid="product-description"
              >
                {cleanedDescription}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Related Fixtures */}
      <div
        className="content-container py-16 small:py-24"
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
